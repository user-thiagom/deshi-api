import { z } from 'zod'
import { prescribedValuesSchema } from '../programs/program.schema.js'

const valuesSchema = prescribedValuesSchema.refine(
    values => Object.keys(values).length > 0 && !Object.hasOwn(values, 'cargaKg'),
    'Inclua ao menos uma métrica compartilhável. A carga é individual.'
)

export const createProfileSchema = z.object({
    modalidadeId: z.uuid(),
    nome: z.string().trim().min(1).max(100),
    valores: valuesSchema
}).strict()

export const profileRevisionSchema = z.object({ atualizadoEm: z.iso.datetime() }).strict()
export const updateProfileSchema = createProfileSchema.omit({ modalidadeId: true }).extend(profileRevisionSchema.shape)
export const listProfilesSchema = createProfileSchema.pick({ modalidadeId: true })
export type ProfileInput = z.infer<typeof createProfileSchema>
