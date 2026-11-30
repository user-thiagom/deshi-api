import { ConfiguracaoError } from '../configuracoes-atividades/configuracoes-atividades.errors.js'
import { definirCamposSchema } from '../configuracoes-atividades/configuracoes-atividades.schema.js'
import type { ProgramCatalogRepository } from '../programs/repositories/program-catalog.repository.js'
import type { PrescriptionProfileRepository } from './prescription-profile.repository.js'
import type { ProfileInput } from './prescription-profile.schema.js'

export class PrescriptionProfileService {
    constructor(private readonly profiles: PrescriptionProfileRepository,
        private readonly catalog: Pick<ProgramCatalogRepository, 'hasProfessionalModality'>) {}

    async list(owner: string, modality: string) {
        await this.ensureModality(owner, modality)
        return this.profiles.list(owner, modality)
    }

    async create(owner: string, input: ProfileInput) {
        await this.validate(owner, input)
        return this.profiles.create(owner, input)
    }

    async update(owner: string, id: string, expected: Date, input: Omit<ProfileInput, 'modalidadeId'>) {
        const current = await this.find(owner, id)
        if (current.atualizadoEm.getTime() !== expected.getTime()) throw this.conflict()
        await this.validate(owner, { ...input, modalidadeId: current.modalidadeId })
        const updated = await this.profiles.update(owner, id, expected, input)
        if (updated) return updated
        await this.find(owner, id)
        throw this.conflict()
    }

    async remove(owner: string, id: string, expected: Date) {
        if (await this.profiles.remove(owner, id, expected)) return
        await this.find(owner, id)
        throw this.conflict()
    }

    private async find(owner: string, id: string) {
        const current = await this.profiles.find(owner, id)
        if (!current) throw new ConfiguracaoError(404, 'Perfil não encontrado.')
        return current
    }

    private async ensureModality(owner: string, modality: string) {
        if (!await this.catalog.hasProfessionalModality(owner, modality)) {
            throw new ConfiguracaoError(404, 'Modalidade não encontrada ou não habilitada.')
        }
    }

    private async validate(owner: string, input: ProfileInput) {
        await this.ensureModality(owner, input.modalidadeId)
        const definitions = await this.profiles.fields(owner, input.modalidadeId)
        const fields = definitions.flatMap(({ fields }) => {
            const result = definirCamposSchema.safeParse({ campos: fields })
            return result.success ? result.data.campos : []
        })
        // Cada métrica deve servir a pelo menos uma atividade acessível. O editor valida os alvos individualmente.
        for (const [key, value] of Object.entries(input.valores)) {
            if (!fields.some(field => field.chave === key && value >= field.min && (field.max === undefined || value <= field.max))) {
                throw new ConfiguracaoError(400, `Métrica ou valor incompatível com a modalidade: ${key}.`)
            }
        }
    }

    private conflict() {
        return new ConfiguracaoError(409, 'O perfil mudou desde a última consulta. Recarregue a lista para revisar.')
    }
}
