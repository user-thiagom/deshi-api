import { createHash, randomUUID } from 'node:crypto'
import { ModalidadeRepository } from '../modalidades/repositories/modalidade.repository.js'
import { PersonalizacaoAtividadeRepository } from './repositories/atividade.repository.js'
import { AtividadeError, ModalidadeDaAtividadeNaoEncontradaError } from './atividades.errors.js'
import { AtualizarAtividadeBody, CriarAtividadeBody, ListarAtividadesQuery, PersonalizarAtividadeBody, criarAtividadeSchema } from './atividades.schema.js'
import { Atividade } from './atividades.types.js'
import { ConfiguracaoAtividadeService } from '../configuracoes-atividades/configuracoes-atividades.service.js'
import { METRICAS, type CampoConfiguracao } from '../configuracoes-atividades/configuracoes-atividades.types.js'

function idDaCopia(profissionalId: string, origemId: string, operacaoId: string) {
    const h = createHash('sha256').update(JSON.stringify([profissionalId, origemId, operacaoId.toLowerCase()])).digest('hex')
    return [h.slice(0, 8), h.slice(8, 12), '8' + h.slice(13, 16), 'a' + h.slice(17, 20), h.slice(20, 32)].join('-')
}

function reaproveitarValores(valores: Record<string, number>, campos: CampoConfiguracao[]) {
    const omitidas: string[] = []
    const aceitos: Record<string, number> = {}
    for (const [chave, valor] of Object.entries(valores)) {
        const campo = campos.find((item) => item.chave === chave)
        if (!campo || valor < (campo.min ?? METRICAS[campo.chave].min) ||
            (campo.max !== undefined && valor > campo.max)) {
            omitidas.push(chave)
        } else {
            aceitos[chave] = valor
        }
    }
    const pendentes = campos.filter((campo) => campo.obrigatorio && !Object.hasOwn(aceitos, campo.chave)).map((campo) => campo.chave)
    return { aceitos, omitidas, pendentes }
}

export class AtividadeService {
    constructor(
        private readonly atividadeRepository: PersonalizacaoAtividadeRepository,
        private readonly modalidadeRepository: Pick<ModalidadeRepository, 'listarCatalogo' | 'buscarIdsPorProfissional'>,
        private readonly configuracoes: Pick<ConfiguracaoAtividadeService, 'consultarCampos' | 'consultarPrescricao'>
    ) { }

    private async validarModalidade(modalidadeId: string): Promise<void> {
        const modalidades = await this.modalidadeRepository.listarCatalogo()
        if (!modalidades.some((modalidade) => modalidade.id === modalidadeId)) {
            throw new ModalidadeDaAtividadeNaoEncontradaError()
        }
    }

    async listar(profissionalId: string, filtros: ListarAtividadesQuery): Promise<Atividade[]> {
        if (filtros.modalidadeId) {
            await this.validarModalidade(filtros.modalidadeId)
        }

        const atividades = await this.atividadeRepository.listar()
        const busca = filtros.busca?.toLocaleLowerCase('pt-BR')
        return atividades.filter((atividade) =>
            (atividade.origem === 'PADRAO' ||
                (atividade.origem === 'PERSONALIZADA' && atividade.profissionalId === profissionalId)) &&
            (!busca || atividade.nome.toLocaleLowerCase('pt-BR').includes(busca)) &&
            (!filtros.modalidadeId || atividade.modalidadeId === filtros.modalidadeId)
        )
    }

    async criar(profissionalId: string, dados: CriarAtividadeBody): Promise<Atividade> {
        await this.validarModalidade(dados.modalidadeId)
        const atividade: Atividade = {
            id: randomUUID(),
            nome: dados.nome,
            modalidadeId: dados.modalidadeId,
            ...(dados.descricao !== undefined ? { descricao: dados.descricao } : {}),
            ...(dados.midiaUrl !== undefined ? { midiaUrl: dados.midiaUrl } : {}),
            ...(dados.grupoMuscular !== undefined ? { grupoMuscular: dados.grupoMuscular } : {}),
            origem: 'PERSONALIZADA',
            profissionalId
        }
        await this.atividadeRepository.criar(atividade)
        return atividade
    }

    async personalizar(profissionalId: string, origemId: string, dados: PersonalizarAtividadeBody) {
        const origem = await this.atividadeRepository.buscarPorId(origemId)
        if (!origem || (origem.origem !== 'PADRAO' && origem.profissionalId !== profissionalId)) {
            throw new AtividadeError(404, 'Atividade não encontrada.')
        }

        const id = idDaCopia(profissionalId, origem.id, dados.operacaoId)
        const resultadoAnterior = async () => {
            const atividade = await this.atividadeRepository.buscarPorId(id)
            return atividade?.profissionalId === profissionalId ? { atividade, criada: false } : null
        }
        const anterior = await resultadoAnterior()
        if (anterior) return anterior

        await this.validarModalidade(origem.modalidadeId)
        const habilitadas = await this.modalidadeRepository.buscarIdsPorProfissional(profissionalId)
        if (!habilitadas.includes(origem.modalidadeId)) {
            throw new AtividadeError(403, 'Habilite a modalidade deste exercício antes de personalizá-lo.')
        }

        const definicao = dados.reaproveitarMetas
            ? await this.configuracoes.consultarPrescricao(origem.id, profissionalId)
            : { ...await this.configuracoes.consultarCampos(origem.id, profissionalId), configuracaoPadrao: null }
        const campos = dados.campos ?? definicao.campos
        const midiaUrl = dados.midiaUrl === undefined ? origem.midiaUrl : dados.midiaUrl
        if (midiaUrl && !criarAtividadeSchema.shape.midiaUrl.safeParse(midiaUrl).success) {
            throw new AtividadeError(400, 'Escolha uma URL válida ou remova a mídia.')
        }
        const descricao = dados.descricao ?? origem.descricao
        const grupoMuscular = dados.grupoMuscular === undefined ? origem.grupoMuscular : dados.grupoMuscular
        const atividade: Atividade = {
            id, nome: dados.nome, modalidadeId: origem.modalidadeId, origem: 'PERSONALIZADA', profissionalId,
            ...(descricao ? { descricao } : {}), ...(midiaUrl ? { midiaUrl } : {}),
            ...(grupoMuscular ? { grupoMuscular } : {})
        }

        const original = dados.reaproveitarMetas ? definicao.configuracaoPadrao?.valores : undefined
        const revisao = original && reaproveitarValores(original, campos)
        const metas = revisao && !revisao.pendentes.length && Object.keys(revisao.aceitos).length ? revisao.aceitos : undefined
        try {
            await this.atividadeRepository.criarCopia(atividade, campos, metas)
        } catch (error) {
            if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
                const repetida = await resultadoAnterior()
                if (repetida) return repetida
            }
            throw error
        }
        return {
            atividade, criada: true,
            ...(dados.reaproveitarMetas && { metasHabituais: {
                estado: metas ? 'reaproveitadas' : original ? 'incompativeis' : 'indisponiveis',
                omitidas: revisao?.omitidas ?? [], pendentes: revisao?.pendentes ?? []
            } })
        }
    }

    async atualizar(profissionalId: string, atividadeId: string, dados: AtualizarAtividadeBody): Promise<Atividade | null> {
        const existente = await this.atividadeRepository.buscarPorId(atividadeId)
        if (!existente || existente.origem !== 'PERSONALIZADA' || existente.profissionalId !== profissionalId) return null
        await this.validarModalidade(dados.modalidadeId)

        if (dados.modalidadeId !== existente.modalidadeId && await this.atividadeRepository.estaEmUso(atividadeId)) {
            throw new AtividadeError(409, 'A modalidade de uma atividade usada em programas, sessões ou modelos ativos não pode ser alterada.')
        }
        const atividade: Atividade = {
            id: existente.id,
            nome: dados.nome,
            modalidadeId: dados.modalidadeId,
            ...(dados.descricao ? { descricao: dados.descricao } : {}),
            ...(dados.midiaUrl ? { midiaUrl: dados.midiaUrl } : {}),
            ...(dados.grupoMuscular ? { grupoMuscular: dados.grupoMuscular } : {}),
            origem: 'PERSONALIZADA',
            profissionalId
        }
        const atualizada = await this.atividadeRepository.atualizar(atividade)
        return atualizada ? atividade : null
    }
}
