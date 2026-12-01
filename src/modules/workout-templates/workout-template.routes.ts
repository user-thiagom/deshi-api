import type { FastifyInstance } from 'fastify'
import { ZodError } from 'zod'
import { authenticate } from '../../shared/auth/authenticate.js'
import { authorizeProfile } from '../../shared/auth/authorize-profile.js'
import { prisma } from '../../shared/database/prisma.js'
import { internalErrorHandler } from '../../shared/http/internal-error.js'
import { PrismaProgramCatalogRepository } from '../../shared/database/repositories.js'
import { ConfiguracaoError } from '../configuracoes-atividades/configuracoes-atividades.errors.js'
import { definirCamposSchema } from '../configuracoes-atividades/configuracoes-atividades.schema.js'
import { validateActivityPrescription } from '../configuracoes-atividades/validate-prescription.js'
import { programIdParamsSchema } from '../programs/program.schema.js'
import officialTemplates from './official-templates.json' with { type: 'json' }
import multimodalTemplates from './multimodal-templates.json' with { type: 'json' }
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

    server.get('/modelos-treino/oficiais', guard, templateController(200, async () =>
        [...officialTemplates, ...await availableMultimodal(multimodalTemplates)]
            .map(({ atividades, ...summary }) => ({ ...summary, quantidadeAtividades: atividades.length }))))
    server.get('/modelos-treino/oficiais/:id', guard, templateController(200, async request => {
        const { id } = request.params as { id: string }
        const original = officialTemplates.find(item => item.id === id)
        if (original) return original
        const candidate = multimodalTemplates.find(item => item.id === id)
        const [model] = candidate ? await availableMultimodal([candidate]) : []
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


async function availableMultimodal(candidates: typeof multimodalTemplates) {
    // Só oferece uma composição se ela puder ser usada no banco da API que recebe a requisição.
    const ids = [...new Set(candidates.flatMap(model => model.atividades.map(item => item.atividadeId)))]
    const activities = await prisma.activity.findMany({
        where: { id: { in: ids }, origin: 'PADRAO', professionalId: null },
        select: { id: true, modalityId: true, fieldDefinition: { select: { fields: true } } }
    })
    const byId = new Map(activities.map(activity => [activity.id, activity]))
    return candidates.filter(model => model.atividades.every(item => {
        const activity = byId.get(item.atividadeId)
        if (!activity?.fieldDefinition || activity.modalityId !== model.modalidadeId) return false
        try {
            validateActivityPrescription(item.atividadeId, {
                atividadeId: item.atividadeId, campos: definirCamposSchema.parse({ campos: activity.fieldDefinition.fields }).campos
            }, item.valores)
            return true
        } catch (error) {
            if (error instanceof ConfiguracaoError || error instanceof ZodError) return false
            throw error
        }
    }))
}
