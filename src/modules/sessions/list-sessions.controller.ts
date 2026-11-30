import { sessionHistoryQuery } from './session-history-query.js'
import type { FastifyReply, FastifyRequest } from 'fastify'

import { sessionsService } from './sessions.controller.js'

export async function listSessionsController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  try {
    const filters = sessionHistoryQuery.safeParse(request.query ?? {})
    if (!filters.success) return reply.code(400).send({ message: 'Filtros de histórico inválidos.' })
    const sessions = await sessionsService.getStudentSessions(request.user.userId, filters.data)

    return reply.status(200).send(sessions)
  } catch (error) {
    request.log.error(error)

    return reply.status(500).send({
      message: 'Erro interno ao consultar histórico de sessões.'
    })
  }
}