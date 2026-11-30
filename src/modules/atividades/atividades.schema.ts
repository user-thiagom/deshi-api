import { z } from 'zod'
import { definirCamposSchema } from '../configuracoes-atividades/configuracoes-atividades.schema.js'

export const listarAtividadesSchema = z.object({
    busca: z.string().trim().optional(),
    modalidadeId: z.uuid().optional()
}).strict()

export const criarAtividadeSchema = z.object({
    nome: z.string().trim().min(1),
    descricao: z.string().trim().optional(),
    midiaUrl: z.url({ protocol: /^https?$/ }).optional(),
    grupoMuscular: z.string().trim().min(1).optional(),
    modalidadeId: z.uuid()
}).strict()

export const atualizarAtividadeSchema = criarAtividadeSchema.omit({ modalidadeId: true }).extend({
    modalidadeId: z.uuid()
})

export type ListarAtividadesQuery = z.infer<typeof listarAtividadesSchema>
export type CriarAtividadeBody = z.infer<typeof criarAtividadeSchema>
export type AtualizarAtividadeBody = z.infer<typeof atualizarAtividadeSchema>

export const personalizarAtividadeSchema = criarAtividadeSchema.omit({ modalidadeId: true, midiaUrl: true }).extend({
    grupoMuscular: criarAtividadeSchema.shape.grupoMuscular.nullable(),
    operacaoId: z.uuid(),
    midiaUrl: criarAtividadeSchema.shape.midiaUrl.nullable(),
    campos: definirCamposSchema.shape.campos.optional(),
    reaproveitarMetas: z.boolean().optional()
})

export type PersonalizarAtividadeBody = z.infer<typeof personalizarAtividadeSchema>
