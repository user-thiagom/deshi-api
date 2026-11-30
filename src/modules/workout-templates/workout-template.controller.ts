import type { FastifyReply, FastifyRequest } from 'fastify'
import { ZodError } from 'zod'
import { ConfiguracaoError } from '../configuracoes-atividades/configuracoes-atividades.errors.js'

export function templateController(status: number, action: (request: FastifyRequest, owner: string) => unknown, invalidMessage = 'Dados do modelo inválidos.') {
    return async (request: FastifyRequest, reply: FastifyReply) => {
        try {
            const result = await action(request, request.user!.userId)
            return reply.code(status).send(result)
        } catch (error) {
            if (error instanceof ConfiguracaoError) return reply.code(error.statusCode).send({ message: error.message })
            if (error instanceof ZodError) return reply.code(400).send({ message: invalidMessage, issues: error.issues })
            throw error
        }
    }
}
