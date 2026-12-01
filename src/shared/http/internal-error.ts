import { Prisma } from '@prisma/client'
import type { RouteOptions } from 'fastify'

const unavailableCodes = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2021', 'P2022', 'P2024'])

export function internalErrorHandler(message: string): NonNullable<RouteOptions['errorHandler']> {
    return (error, request, reply) => {
        if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) return reply.send(error)
        const prismaCode = error instanceof Prisma.PrismaClientKnownRequestError ? error.code
            : error instanceof Prisma.PrismaClientInitializationError ? error.errorCode : undefined
        // The route pattern and request ID identify failures without logging parameters or Prisma diagnostics.
        request.log.error({
            method: request.method,
            route: request.routeOptions.url,
            errorType: error instanceof Error ? error.name : typeof error,
            prismaCode
        }, 'Falha interna ao processar a operação.')

        return reply.code(prismaCode && unavailableCodes.has(prismaCode) ? 503 : 500).send({ message })
    }
}
