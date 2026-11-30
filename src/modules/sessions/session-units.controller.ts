import { PrismaUserRepository } from '../../shared/database/repositories.js'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { z, ZodError } from 'zod'
import { ConfiguracaoError } from '../configuracoes-atividades/configuracoes-atividades.errors.js'
import { InvalidActivityStateError, SessionActivityNotFoundError, SessionNotFoundError } from './sessions.errors.js'
import type { SessionsService } from './sessions.service.js'

const users = new PrismaUserRepository()
const input = z.object({ number: z.number().int().positive(), values: z.record(z.string(), z.number()) }).strict()
const correction = input.extend({ revision: z.iso.datetime() })

export function sessionUnitController(service: SessionsService, operation: 'state' | 'record' | 'correct') {
    return async (request: FastifyRequest, reply: FastifyReply) => {
        try {
            const { sessionId, activityId } = request.params as { sessionId: string; activityId: string }
            const owner = request.user.userId
            if (operation === 'state') {
                const session = await service.getStudentSessionState(sessionId, owner)
                const professional = await users.findById(session.professionalId)
                return { ...session, ...(professional?.name && { professionalName: professional.name }) }
            }
            if (operation === 'correct') {
                const { number, revision, values } = correction.parse(request.body)
                return await service.reviseUnit(sessionId, owner, activityId, number, new Date(revision), values)
            }
            const { number, values } = input.parse(request.body)
            return await service.recordUnit(sessionId, owner, activityId, number, values)
        } catch (error) {
            if (error instanceof SessionNotFoundError || error instanceof SessionActivityNotFoundError) return reply.code(404).send({ message: error.message })
            if (error instanceof InvalidActivityStateError) return reply.code(409).send({ message: error.message })
            if (error instanceof ConfiguracaoError) return reply.code(error.statusCode).send({ message: error.message })
            if (error instanceof ZodError) return reply.code(400).send({ message: 'Revise os dados da unidade.' })
            throw error
        }
    }
}
