import { z } from 'zod'
import { prescribedValuesSchema } from '../programs/program.schema.js'

export const activitySchema = z.object({
    atividadeId: z.uuid(),
    ordem: z.number().int().positive().max(2147483647),
    valores: prescribedValuesSchema.optional()
}).strict()

const activitiesSchema = z.array(activitySchema).min(1).superRefine((items, context) => {
    const ids = new Set<string>()
    const orders = new Set<number>()
    items.forEach(({ atividadeId, ordem }, index) => {
        if (ids.has(atividadeId)) context.addIssue({ code: 'custom', path: [index, 'atividadeId'], message: 'A atividade não pode ser repetida.' })
        if (orders.has(ordem)) context.addIssue({ code: 'custom', path: [index, 'ordem'], message: 'A ordem não pode ser repetida.' })
        ids.add(atividadeId)
        orders.add(ordem)
    })
})

export const createTemplateSchema = z.object({
    nome: z.string().trim().min(1).max(100),
    descricao: z.string().trim().max(1000).optional(),
    iconeUrl: z.url({ protocol: /^https?$/ }).optional(),
    modalidadeId: z.uuid(),
    atividades: activitiesSchema
}).strict()

export const revisionSchema = z.object({ atualizadoEm: z.iso.datetime() }).strict()
export const updateTemplateSchema = createTemplateSchema.extend(revisionSchema.shape)
export type TemplateInput = z.infer<typeof createTemplateSchema>
