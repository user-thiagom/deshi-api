import type { FastifyInstance } from 'fastify'
import { authenticate } from '../../shared/auth/authenticate.js'
import { authorizeProfile } from '../../shared/auth/authorize-profile.js'
import { prisma } from '../../shared/database/prisma.js'
import { internalErrorHandler } from '../../shared/http/internal-error.js'
import { PrismaProgramCatalogRepository } from '../../shared/database/repositories.js'
import { ConfiguracaoError } from '../configuracoes-atividades/configuracoes-atividades.errors.js'
import { programIdParamsSchema } from '../programs/program.schema.js'
import officialTemplates from './official-templates.json' with { type: 'json' }
import { WorkoutTemplateRepository } from './workout-template.repository.js'
import { WorkoutTemplateService } from './workout-template.service.js'
import { createTemplateSchema, revisionSchema, updateTemplateSchema } from './workout-template.schema.js'
import { templateController } from './workout-template.controller.js'

const service = new WorkoutTemplateService(new WorkoutTemplateRepository(prisma), new PrismaProgramCatalogRepository())

export async function workoutTemplateRoutes(server: FastifyInstance) {
    const guard = {
        preHandler: [authenticate, authorizeProfile('PROFESSIONAL')],
        errorHandler: internalErrorHandler('Não foi possível concluir a operação com o modelo. Tente novamente.')
    }

    server.get('/modelos-treino/oficiais', guard, templateController(200, () =>
        officialTemplates.map(({ atividades, ...summary }) => ({ ...summary, quantidadeAtividades: atividades.length }))))
    server.get('/modelos-treino/oficiais/:id', guard, templateController(200, request => {
        const { id } = request.params as { id: string }
        const model = officialTemplates.find(item => item.id === id)
        if (!model) throw new ConfiguracaoError(404, 'Modelo não encontrado.')
        return model
    }))
    server.get('/modelos-treino', guard, templateController(200, (_, owner) => service.list(owner)))
    server.get('/modelos-treino/:id', guard, templateController(200, (request, owner) =>
        service.find(owner, programIdParamsSchema.parse(request.params).id)))
    server.post('/modelos-treino', guard, templateController(201, (request, owner) =>
        service.create(owner, createTemplateSchema.parse(request.body))))
    server.put('/modelos-treino/:id', guard, templateController(200, (request, owner) => {
        const { atualizadoEm, ...input } = updateTemplateSchema.parse(request.body)
        return service.update(owner, programIdParamsSchema.parse(request.params).id, new Date(atualizadoEm), input)
    }))
    server.post('/modelos-treino/:id/arquivar', guard, templateController(204, (request, owner) => {
        const { atualizadoEm } = revisionSchema.parse(request.body)
        return service.archive(owner, programIdParamsSchema.parse(request.params).id, new Date(atualizadoEm))
    }))
}
