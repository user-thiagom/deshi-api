import { z } from 'zod'

export const sessionHistoryQuery = z.object({
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
    programId: z.string().trim().min(1).max(100).optional(),
    activityId: z.string().trim().min(1).max(100).optional(),
}).strict().refine(({ from, to }) => !from || !to || Date.parse(from) < Date.parse(to), 'Período inválido.')
    .transform(({ from, to, ...query }) => ({
        ...query, ...(from && { from: new Date(from) }), ...(to && { to: new Date(to) }),
    }))

export type SessionHistoryScope = z.output<typeof sessionHistoryQuery> & { professionalId?: string }
