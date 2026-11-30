import { randomUUID } from 'node:crypto'
import type { PrescriptionProfile, PrismaClient } from '@prisma/client'
import type { ProfileInput } from './prescription-profile.schema.js'

function serialize(row: PrescriptionProfile) {
    return {
        id: row.id, modalidadeId: row.modalityId, nome: row.name,
        valores: row.values as Record<string, number>, criadoEm: row.createdAt, atualizadoEm: row.updatedAt
    }
}

export class PrescriptionProfileRepository {
    constructor(private readonly db: PrismaClient) {}

    async list(professionalId: string, modalityId: string) {
        return (await this.db.prescriptionProfile.findMany({
            where: { professionalId, modalityId }, orderBy: [{ name: 'asc' }, { id: 'asc' }]
        })).map(serialize)
    }

    async find(professionalId: string, id: string) {
        const row = await this.db.prescriptionProfile.findUnique({ where: { id, professionalId } })
        return row && serialize(row)
    }

    async create(professionalId: string, input: ProfileInput) {
        return serialize(await this.db.prescriptionProfile.create({
            data: { id: randomUUID(), professionalId, modalityId: input.modalidadeId, name: input.nome, values: input.valores }
        }))
    }

    async update(professionalId: string, id: string, expected: Date, input: Omit<ProfileInput, 'modalidadeId'>) {
        // PostgreSQL reavalia a revisão após o bloqueio da linha concorrente.
        const [row] = await this.db.prescriptionProfile.updateManyAndReturn({
            where: { id, professionalId, updatedAt: expected },
            data: { name: input.nome, values: input.valores, updatedAt: new Date(Math.max(Date.now(), expected.getTime() + 1)) }
        })
        return row ? serialize(row) : null
    }

    async remove(professionalId: string, id: string, expected: Date) {
        return (await this.db.prescriptionProfile.deleteMany({ where: { id, professionalId, updatedAt: expected } })).count > 0
    }

    async fields(professionalId: string, modalityId: string) {
        return this.db.activityFieldDefinition.findMany({
            where: { activity: { modalityId, OR: [{ origin: 'PADRAO' }, { origin: 'PERSONALIZADA', professionalId }] } },
            select: { fields: true }
        })
    }
}
