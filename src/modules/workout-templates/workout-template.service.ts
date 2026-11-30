import { ConfiguracaoError } from '../configuracoes-atividades/configuracoes-atividades.errors.js'
import { validateActivityPrescription } from '../configuracoes-atividades/validate-prescription.js'
import { ProgramCatalogRepository } from '../programs/repositories/program-catalog.repository.js'
import { WorkoutTemplateRepository } from './workout-template.repository.js'
import type { TemplateInput } from './workout-template.schema.js'

const notFound = () => new ConfiguracaoError(404, 'Modelo não encontrado.')

export class WorkoutTemplateService {
    constructor(private readonly templates: Pick<WorkoutTemplateRepository, 'list' | 'find' | 'create' | 'update' | 'archive'>,
        private readonly catalog: Required<Pick<ProgramCatalogRepository, 'findActivity' | 'findActivityFields' | 'hasProfessionalModality'>>) {}

    list(owner: string) { return this.templates.list(owner) }

    async find(owner: string, id: string) {
        const model = await this.templates.find(owner, id)
        if (!model) throw notFound()
        return model
    }

    private async validate(owner: string, model: TemplateInput) {
        if (!await this.catalog.hasProfessionalModality(owner, model.modalidadeId)) {
            throw new ConfiguracaoError(404, 'Modalidade não encontrada ou não habilitada.')
        }
        for (const { atividadeId, valores } of model.atividades) {
            const activity = await this.catalog.findActivity(atividadeId)
            if (!activity || (activity.origem === 'PERSONALIZADA' && activity.profissionalId !== owner)) {
                throw new ConfiguracaoError(404, 'Atividade não encontrada.')
            }
            if (activity.modalidadeId !== model.modalidadeId) {
                throw new ConfiguracaoError(400, 'Atividade de outra modalidade.')
            }
            if (valores && Object.keys(valores).length) {
                validateActivityPrescription(atividadeId, await this.catalog.findActivityFields(atividadeId), valores, false)
            }
        }
    }

    async create(owner: string, model: TemplateInput) {
        await this.validate(owner, model)
        return this.templates.create(owner, model)
    }

    async update(owner: string, id: string, expected: Date, model: TemplateInput) {
        const current = await this.find(owner, id)
        if (current.atualizadoEm.getTime() !== expected.getTime()) throw this.conflict()
        await this.validate(owner, model)
        const updated = await this.templates.update(owner, id, expected, model)
        if (!updated) {
            await this.find(owner, id)
            throw this.conflict()
        }
        return updated
    }

    async archive(owner: string, id: string, expected: Date) {
        if (await this.templates.archive(owner, id, expected)) return
        await this.find(owner, id)
        throw this.conflict()
    }

    private conflict() {
        return new ConfiguracaoError(409, 'O modelo foi alterado. Reabra a versão atual antes de salvar.')
    }
}
