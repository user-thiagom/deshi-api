import { randomUUID } from 'node:crypto'
import { AtividadeRepository } from '../atividades/repositories/atividade.repository.js'
import { CamposRepository } from './repositories/campos.repository.js'
import { ConfiguracaoRepository } from './repositories/configuracao.repository.js'
import { CamposAtividade, ConfiguracaoAtividade, METRICAS } from './configuracoes-atividades.types.js'
import { ConfiguracaoError } from './configuracoes-atividades.errors.js'
import { CriarConfiguracaoBody, DefinirCamposBody, criarConfiguracaoSchema, definirCamposSchema } from './configuracoes-atividades.schema.js'

export class ConfiguracaoAtividadeService {
    constructor(
        private readonly atividades: Pick<AtividadeRepository, 'listar' | 'buscarPorId'>,
        private readonly campos: CamposRepository,
        private readonly configuracoes: ConfiguracaoRepository
    ) { }

    private async atividadeAcessivel(atividadeId: string, profissionalId: string) {
        const atividade = this.atividades.buscarPorId
            ? await this.atividades.buscarPorId(atividadeId)
            : (await this.atividades.listar()).find((item) => item.id === atividadeId)
        if (!atividade || (atividade.origem !== 'PADRAO' && atividade.profissionalId !== profissionalId)) {
            throw new ConfiguracaoError(404, 'Atividade não encontrada.')
        }
        return atividade
    }

    async consultarCampos(atividadeId: string, profissionalId: string): Promise<CamposAtividade> {
        await this.atividadeAcessivel(atividadeId, profissionalId)
        return this.buscarDefinicao(atividadeId)
    }

    private async buscarDefinicao(atividadeId: string): Promise<CamposAtividade> {
        const definicao = await this.campos.buscarPorAtividade(atividadeId)
        if (!definicao) {
            throw new ConfiguracaoError(409, 'Defina os campos da atividade antes de configurá-la.')
        }
        // Valida também o catálogo armazenado; JSON nunca contém código executável.
        const { campos } = definirCamposSchema.parse({ campos: definicao.campos })
        return { atividadeId, campos }
    }

    async definirCampos(atividadeId: string, profissionalId: string, dados: DefinirCamposBody): Promise<CamposAtividade> {
        const atividade = await this.atividadeAcessivel(atividadeId, profissionalId)
        if (atividade.origem === 'PADRAO') {
            throw new ConfiguracaoError(403, 'Os campos de atividades padrão são definidos pelo sistema.')
        }
        const resultado = definirCamposSchema.safeParse(dados)
        if (!resultado.success) throw new ConfiguracaoError(400, 'Definição de campos inválida.')
        const definicao = { atividadeId, campos: resultado.data.campos }
        await this.campos.criarPersonalizada(definicao)
        return definicao
    }

    async consultarPrescricao(atividadeId: string, profissionalId: string) {
        const atividade = await this.atividadeAcessivel(atividadeId, profissionalId)
        const definicao = await this.buscarDefinicao(atividadeId)
        const configuracoes = await this.configuracoes.listarPorAtividadeEProfissional(atividadeId, profissionalId)
        const padrao = configuracoes.sort((a, b) =>
            Date.parse(b.atualizadoEm) - Date.parse(a.atualizadoEm) || b.id.localeCompare(a.id)
        ).find((configuracao) => {
            if (!criarConfiguracaoSchema.safeParse({ valores: configuracao.valores }).success) return false
            try {
                this.validarValores(definicao.campos, configuracao.valores)
                return true
            } catch (error) {
                if (error instanceof ConfiguracaoError) return false
                throw error
            }
        })
        return { ...definicao, midiaUrl: atividade.midiaUrl ?? null, configuracaoPadrao: padrao ? { valores: padrao.valores } : null }
    }

    private validarValores(campos: CamposAtividade['campos'], valores: CriarConfiguracaoBody['valores']): void {
        const permitidos = new Set(campos.map((campo) => campo.chave))
        for (const chave of Object.keys(valores)) {
            if (!permitidos.has(chave as typeof campos[number]['chave'])) {
                throw new ConfiguracaoError(400, `Parâmetro não permitido: ${chave}.`)
            }
        }
        for (const campo of campos) {
            const presente = Object.hasOwn(valores, campo.chave)
            if (!presente) {
                if (campo.obrigatorio) throw new ConfiguracaoError(400, `Parâmetro obrigatório: ${campo.chave}.`)
                continue
            }
            const valor = valores[campo.chave]
            if (typeof valor !== 'number' || !Number.isFinite(valor) ||
                (campo.tipo !== 'decimal' && !Number.isSafeInteger(valor))) {
                throw new ConfiguracaoError(400, `Tipo inválido: ${campo.chave}.`)
            }
            if (valor < (campo.min ?? METRICAS[campo.chave].min) ||
                (campo.max !== undefined && valor > campo.max)) {
                throw new ConfiguracaoError(400, `Valor fora dos limites: ${campo.chave}.`)
            }
        }
    }

    async criar(atividadeId: string, profissionalId: string, dados: CriarConfiguracaoBody): Promise<ConfiguracaoAtividade> {
        const { campos } = await this.consultarCampos(atividadeId, profissionalId)
        this.validarValores(campos, dados.valores)
        const agora = new Date().toISOString()
        const configuracao: ConfiguracaoAtividade = {
            id: randomUUID(), atividadeId, profissionalId,
            valores: { ...dados.valores }, criadoEm: agora, atualizadoEm: agora
        }
        await this.configuracoes.criar(configuracao)
        return configuracao
    }

    async buscarPorId(id: string, profissionalId: string): Promise<ConfiguracaoAtividade> {
        const configuracao = await this.configuracoes.buscarPorId(id)
        if (!configuracao || configuracao.profissionalId !== profissionalId) {
            throw new ConfiguracaoError(404, 'Configuração não encontrada.')
        }
        return configuracao
    }
}
