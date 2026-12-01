import type { FastifyInstance } from 'fastify'
import { authenticate } from '../../shared/auth/authenticate.js'
import { authorizeProfile } from '../../shared/auth/authorize-profile.js'
import { prisma } from '../../shared/database/prisma.js'
import { internalErrorHandler } from '../../shared/http/internal-error.js'
import { PrismaProgramCatalogRepository } from '../../shared/database/repositories.js'
import { programIdParamsSchema } from '../programs/program.schema.js'
import { templateController } from '../workout-templates/workout-template.controller.js'
import { PrescriptionProfileRepository } from './prescription-profile.repository.js'
import { createProfileSchema, listProfilesSchema, profileRevisionSchema, updateProfileSchema } from './prescription-profile.schema.js'
import { PrescriptionProfileService } from './prescription-profile.service.js'

const service = new PrescriptionProfileService(new PrescriptionProfileRepository(prisma), new PrismaProgramCatalogRepository())

export async function prescriptionProfileRoutes(server: FastifyInstance) {
    const guard = {
        preHandler: [authenticate, authorizeProfile('PROFESSIONAL')],
        errorHandler: internalErrorHandler('Não foi possível concluir a operação com o perfil de prescrição. Tente novamente.')
    }
    const handle = (status: number, action: Parameters<typeof templateController>[1]) =>
        templateController(status, action, 'Dados do perfil inválidos.')

    server.get('/perfis-prescricao', guard, handle(200, (request, owner) =>
        service.list(owner, listProfilesSchema.parse(request.query).modalidadeId)))
    server.post('/perfis-prescricao', guard, handle(201, (request, owner) =>
        service.create(owner, createProfileSchema.parse(request.body))))
    server.put('/perfis-prescricao/:id', guard, handle(200, (request, owner) => {
        const { atualizadoEm, ...input } = updateProfileSchema.parse(request.body)
        return service.update(owner, programIdParamsSchema.parse(request.params).id, new Date(atualizadoEm), input)
    }))
    server.delete('/perfis-prescricao/:id', guard, handle(204, (request, owner) => {
        const { atualizadoEm } = profileRevisionSchema.parse(request.query)
        return service.remove(owner, programIdParamsSchema.parse(request.params).id, new Date(atualizadoEm))
    }))
}
