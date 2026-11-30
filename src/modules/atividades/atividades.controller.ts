import { FastifyReply, FastifyRequest } from 'fastify'
import { PrismaAtividadeRepository, PrismaCamposRepository, PrismaConfiguracaoRepository, PrismaModalidadeRepository } from '../../shared/database/repositories.js'
import { AtividadeService } from './atividades.service.js'
import { ConfiguracaoAtividadeService } from '../configuracoes-atividades/configuracoes-atividades.service.js'
import { ConfiguracaoError } from '../configuracoes-atividades/configuracoes-atividades.errors.js'
import { idSchema } from '../configuracoes-atividades/configuracoes-atividades.schema.js'
import { AtividadeError, ModalidadeDaAtividadeNaoEncontradaError } from './atividades.errors.js'
import { AtualizarAtividadeBody, CriarAtividadeBody, ListarAtividadesQuery, PersonalizarAtividadeBody, personalizarAtividadeSchema, atualizarAtividadeSchema, criarAtividadeSchema, listarAtividadesSchema } from './atividades.schema.js'

const atividades = new PrismaAtividadeRepository()
const atividadeService = new AtividadeService(
    atividades,
    new PrismaModalidadeRepository(),
    new ConfiguracaoAtividadeService(atividades, new PrismaCamposRepository(), new PrismaConfiguracaoRepository())
)

export async function listarAtividadesController(request: FastifyRequest<{ Querystring: ListarAtividadesQuery }>, reply: FastifyReply) {
    const resultado = listarAtividadesSchema.safeParse(request.query)
    if (!resultado.success) {
        return reply.status(400).send('Formato de dados inválido!')
    }

    try {
        const atividades = await atividadeService.listar(request.user.userId, resultado.data)
        return reply.status(200).send(atividades)
    } catch (error) {
        if (error instanceof ModalidadeDaAtividadeNaoEncontradaError) {
            return reply.status(400).send(error.message)
        }
        throw error
    }
}

export async function criarAtividadeController(request: FastifyRequest<{ Body: CriarAtividadeBody }>, reply: FastifyReply) {
    const resultado = criarAtividadeSchema.safeParse(request.body)
    if (!resultado.success) {
        return reply.status(400).send('Formato de dados inválido!')
    }

    try {
        const atividade = await atividadeService.criar(request.user.userId, resultado.data)
        return reply.status(201).send(atividade)
    } catch (error) {
        if (error instanceof ModalidadeDaAtividadeNaoEncontradaError) {
            return reply.status(400).send(error.message)
        }
        throw error
    }
}

export async function personalizarAtividadeController(
    request: FastifyRequest<{ Params: { id: string }; Body: PersonalizarAtividadeBody }>,
    reply: FastifyReply
) {
    const params = idSchema.safeParse(request.params)
    const body = personalizarAtividadeSchema.safeParse(request.body)
    if (!params.success || !body.success) {
        return reply.status(400).send({ message: 'Dados inválidos para personalizar o exercício.' })
    }
    try {
        const { criada, ...resultado } = await atividadeService.personalizar(request.user.userId, params.data.id, body.data)
        return reply.status(criada ? 201 : 200).send(resultado)
    } catch (error) {
        if (error instanceof AtividadeError || error instanceof ConfiguracaoError) {
            return reply.status(error.statusCode).send({ message: error.message })
        }
        if (error instanceof ModalidadeDaAtividadeNaoEncontradaError) {
            return reply.status(400).send({ message: error.message })
        }
        throw error
    }
}

export async function atualizarAtividadeController(
    request: FastifyRequest<{ Params: { id: string }; Body: AtualizarAtividadeBody }>,
    reply: FastifyReply
) {
    const resultado = atualizarAtividadeSchema.safeParse(request.body)
    if (!resultado.success) {
        return reply.status(400).send('Formato de dados inválido!')
    }

    try {
        const atividade = await atividadeService.atualizar(request.user.userId, request.params.id, resultado.data)
        if (!atividade) return reply.status(404).send('Atividade personalizada não encontrada.')
        return reply.status(200).send(atividade)
    } catch (error) {
        if (error instanceof AtividadeError) return reply.status(error.statusCode).send({ message: error.message })
        if (error instanceof ModalidadeDaAtividadeNaoEncontradaError) {
            return reply.status(400).send(error.message)
        }
        throw error
    }
}
