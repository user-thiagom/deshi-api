import { sessionHistoryQuery } from './session-history-query.js'
import type { FastifyReply, FastifyRequest } from 'fastify'

import type { SessionsService } from './sessions.service.js'

export function listProfessionalSessionsController(service: SessionsService) {
  return async function (
    request: FastifyRequest<{ Params: { studentId: string } }>,
    reply: FastifyReply
  ) {
    try {
      const filters = sessionHistoryQuery.safeParse(request.query ?? {})
      if (!filters.success) return reply.code(400).send({ message: 'Filtros de histórico inválidos.' })
      const sessions = await service.getProfessionalStudentSessions(request.params.studentId, request.user.userId, filters.data)

      return reply.code(200).send(sessions)
    } catch (error) {
      request.log.error(error)

      return reply.code(500).send({
        message: 'Erro interno ao consultar histórico de sessões.'
      })
    }
  }
}
