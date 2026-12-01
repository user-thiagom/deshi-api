import { readFile } from 'node:fs/promises'
import { definirCamposSchema } from '../../dist/modules/configuracoes-atividades/configuracoes-atividades.schema.js'
import { validateActivityPrescription } from '../../dist/modules/configuracoes-atividades/validate-prescription.js'
import { catalogFiles, DemoError } from '../demo/catalog.mjs'
import { createPlan, demoId, requiredActivities } from '../demo/plan.mjs'
import { fichas, modelos, nomesPerfis, oficiais } from './fichas.mjs'

export const baseDate = '2026-11-30'
const accountId = (key) => demoId(baseDate, 'user', key)
const json = (path) => readFile(new URL('../../' + path, import.meta.url), 'utf8').then(JSON.parse)
export const originalItems = (rows) => rows.map(({ activityId, order, prescribed }) => ({ activityId, order, prescribed }))

export async function expansionPlan() {
    const files = await catalogFiles()
    const definitions = new Map((await json('data/campos-configuracao-atividades.json')).map(row => [row.atividadeId, row.campos]))
    const source = [...files.base, ...files.additions].filter(row => (row.origem ?? 'PADRAO') === 'PADRAO')
        .map(row => ({ id: row.id, name: row.nome, modalityId: row.modalidadeId, origin: 'PADRAO',
            mediaUrl: row.midiaUrl, muscleGroup: row.grupoMuscular,
            fieldDefinition: { fields: row.campos ?? definitions.get(row.id) } }))
    const modalities = files.modalities.map(row => ({ id: row.id, name: row.nome }))
    // A base F continua responsável pelas identidades e pelos snapshots, inclusive a versão 2 de Força A.
    const baseline = createPlan(new Date(baseDate + 'T00:00:00Z'), modalities,
        source.filter(row => requiredActivitiesSet.has(row.name)), files.official)
    const byActivityId = new Map()
    function items(recipe, modalityId, required = true, keepLoad = true) {
        const result = recipe.map(([name, values], index) => {
            const match = source.filter(row => row.name === name && row.modalityId === modalityId)
            if (match.length !== 1) throw new DemoError('Atividade padrão ausente ou ambígua: ' + name)
            const activity = match[0]
            const fields = definirCamposSchema.parse({ campos: activity.fieldDefinition.fields }).campos
            byActivityId.set(activity.id, { ...activity, fieldDefinition: { fields } })
            const prescribed = Object.fromEntries(Object.entries(values).filter(([key]) => keepLoad || key !== 'cargaKg'))
            validateActivityPrescription(activity.id, { atividadeId: activity.id, campos: fields }, prescribed, required)
            return { activityId: activity.id, order: index + 1, prescribed }
        })
        if (new Set(result.map(row => row.activityId)).size !== result.length) throw new DemoError('Ficha com atividades duplicadas.')
        return result
    }

    const programs = []
    for (const [student, recipes] of Object.entries(fichas)) {
        for (const [index, recipe] of recipes.entries()) {
            const row = baseline.programs.find(row => row.id === demoId(baseDate, 'program', student, index) && row.studentId === accountId(student))
            if (!row) throw new DemoError('Ficha não pertence à Etapa F: ' + student)
            const before = { name: row.name, version: row.version, items: originalItems(baseline.programItems.filter(item => item.programId === row.id)) }
            const after = { name: row.name.replace(/ · Demonstração$/, ''), version: row.version + 1, items: items(recipe, row.modalityId) }
            programs.push({ id: row.id, student, modalityId: row.modalityId, professionalId: row.professionalId, studentId: row.studentId, before, after })
        }
    }
    const templates = []
    for (const [owner, recipes] of Object.entries(modelos)) {
        for (const [index, [name, description, recipe]] of recipes.entries()) {
            const row = baseline.templates.find(row => row.id === demoId(baseDate, 'template', owner, index) && row.professionalId === accountId(owner))
            if (!row) throw new DemoError('Modelo não pertence à Etapa F: ' + owner)
            const before = { name: row.name, description: row.description, items: originalItems(baseline.templateItems.filter(item => item.templateId === row.id)) }
            const after = { name, description, items: items(recipe, row.modalityId, true, false) }
            templates.push({ id: row.id, modalityId: row.modalityId, professionalId: row.professionalId, before, after })
        }
    }
    const profiles = baseline.profiles.map(({ id, professionalId, modalityId, name }) => ({
        id, professionalId, modalityId, before: { name }, after: { name: nomesPerfis[modalities.find(item => item.id === modalityId).name] }
    }))
    const official = files.official.map(model => ({
        ...model,
        atividades: items(oficiais[model.id], model.modalidadeId, false, false).map(({ activityId, order, prescribed }) => ({
            atividadeId: activityId, ordem: order,
            // Os modelos oficiais de musculação são estruturas sem cargas ou metas atribuídas.
            ...(Object.keys(prescribed).length && modalities.find(item => item.id === model.modalidadeId).name !== 'Musculação' && { valores: prescribed })
        }))
    }))
    if (programs.length !== baseline.programs.length || templates.length !== baseline.templates.length || official.length !== Object.keys(oficiais).length ||
        profiles.some(item => !item.after.name)) throw new DemoError('A cobertura do manifesto diverge do conjunto da Etapa F.')
    return { baseline, programs, templates, profiles, official, byActivityId, source, modalities }
}

const requiredActivitiesSet = new Set(requiredActivities())
