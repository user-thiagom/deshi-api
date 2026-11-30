import type { FastifyReply, FastifyRequest } from 'fastify'
import { SessionActivityNotFoundError, SessionNotFoundError, SessionNotOwnedByStudentError } from './sessions.errors.js'
import type { SessionsService } from './sessions.service.js'

export function executionFieldsController(service: SessionsService) {
    return async (request: FastifyRequest<{ Params: { sessionId: string; activityId: string } }>, reply: FastifyReply) => {
        try {
            const { sessionId, activityId } = request.params
            return { campos: await service.getExecutionFields(sessionId, request.user.userId, activityId) }
        } catch (error) {
            if (error instanceof SessionNotFoundError || error instanceof SessionActivityNotFoundError || error instanceof SessionNotOwnedByStudentError) {
                return reply.code(404).send({ message: 'Atividade não encontrada na sessão.' })
            }
            throw error
        }
    }
}
