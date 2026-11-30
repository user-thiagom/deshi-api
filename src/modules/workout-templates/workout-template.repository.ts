import { randomUUID } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import type { TemplateInput } from './workout-template.schema.js'

const include = {
    activities: { orderBy: { order: 'asc' }, include: { activity: { select: { name: true, mediaUrl: true } } } }
} satisfies Prisma.WorkoutTemplateInclude

type RecordWithActivities = Prisma.WorkoutTemplateGetPayload<{ include: typeof include }>

function toResponse(row: RecordWithActivities) {
    return {
        id: row.id, profissionalId: row.professionalId, modalidadeId: row.modalityId,
        nome: row.name, descricao: row.description, iconeUrl: row.iconUrl,
        criadoEm: row.createdAt, atualizadoEm: row.updatedAt, arquivadoEm: row.archivedAt,
        atividades: row.activities.map(({ activityId, order, prescribed, activity }) => ({
            atividadeId: activityId, ordem: order, nome: activity.name, midiaUrl: activity.mediaUrl,
            ...(prescribed !== null && { valores: prescribed as Record<string, number> })
        }))
    }
}

const active = (professionalId: string) => ({ professionalId, archivedAt: null })
const fields = (input: TemplateInput) => ({
    name: input.nome, description: input.descricao || null, iconUrl: input.iconeUrl ?? null, modalityId: input.modalidadeId
})
const items = (input: TemplateInput) => input.atividades.map(({ atividadeId, ordem, valores }) => ({
    activityId: atividadeId, order: ordem, prescribed: valores
}))

export class WorkoutTemplateRepository {
    constructor(private readonly db: PrismaClient) {}

    async list(professionalId: string) {
        const rows = await this.db.workoutTemplate.findMany({
            where: active(professionalId), orderBy: { updatedAt: 'desc' },
            select: { id: true, name: true, description: true, modalityId: true, updatedAt: true, _count: { select: { activities: true } } }
        })
        return rows.map(row => ({
            id: row.id, nome: row.name, descricao: row.description, modalidadeId: row.modalityId,
            atualizadoEm: row.updatedAt, quantidadeAtividades: row._count.activities
        }))
    }

    async find(professionalId: string, id: string) {
        const row = await this.db.workoutTemplate.findUnique({ where: { id, ...active(professionalId) }, include })
        return row && toResponse(row)
    }

    async create(professionalId: string, input: TemplateInput) {
        return toResponse(await this.db.workoutTemplate.create({
            data: { id: randomUUID(), professionalId, ...fields(input), activities: { create: items(input) } }, include
        }))
    }

    async update(professionalId: string, id: string, expected: Date, input: TemplateInput) {
        return this.db.$transaction(async tx => {
            // A comparação na escrita bloqueia concorrentes antes de trocar os itens.
            const result = await tx.workoutTemplate.updateMany({
                where: { id, ...active(professionalId), updatedAt: expected },
                data: { ...fields(input), updatedAt: new Date(Math.max(Date.now(), expected.getTime() + 1)) }
            })
            if (!result.count) return null
            await tx.workoutTemplateActivity.deleteMany({ where: { templateId: id } })
            await tx.workoutTemplateActivity.createMany({ data: items(input).map(item => ({ ...item, templateId: id })) })
            return toResponse(await tx.workoutTemplate.findUniqueOrThrow({ where: { id }, include }))
        })
    }

    async archive(professionalId: string, id: string, expected: Date) {
        const archivedAt = new Date(Math.max(Date.now(), expected.getTime() + 1))
        const result = await this.db.workoutTemplate.updateMany({
            where: { id, ...active(professionalId), updatedAt: expected }, data: { archivedAt, updatedAt: archivedAt }
        })
        return result.count > 0
    }
}
