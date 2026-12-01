import { readFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { definirCamposSchema } from '../../dist/modules/configuracoes-atividades/configuracoes-atividades.schema.js'
import { validateActivityPrescription } from '../../dist/modules/configuracoes-atividades/validate-prescription.js'
import { createTemplateSchema } from '../../dist/modules/workout-templates/workout-template.schema.js'
import { requiredActivities } from './plan.mjs'

export class DemoError extends Error {}
const json = (path) => readFile(new URL('../../' + path, import.meta.url), 'utf8').then(JSON.parse)

export const catalogFiles = async () => {
    const [base, additions, modalities, strength, multimodal] = await Promise.all([
        json('data/atividades.json'), json('data/catalogo-multimodal-f.json'), json('data/modalidades.json'),
        json('src/modules/workout-templates/official-templates.json'), json('src/modules/workout-templates/multimodal-templates.json')
    ])
    return { base, additions, modalities, official: [...strength, ...multimodal] }
}

export async function prepareCatalog(tx, { base, additions, modalities, official }) {
    const names = new Set(requiredActivities())
    const source = [...base.filter(row => row.origem === 'PADRAO'), ...additions]
    const officialIds = new Set(official.flatMap(item => item.atividades.map(row => row.atividadeId)))
    const additionIds = new Set(additions.map(row => row.id))
    const required = source.filter(row => names.has(row.nome) || officialIds.has(row.id) || additionIds.has(row.id))
    if (new Set(required.map(row => row.id)).size !== required.length) throw new DemoError('IDs repetidos no catálogo versionado.')
    for (const name of names) if (required.filter(row => row.nome === name).length !== 1) {
        throw new DemoError('Atividade ausente ou ambígua no catálogo versionado: ' + name)
    }
    const currentModalities = await tx.modality.findMany({ where: { id: { in: modalities.map(row => row.id) } } })
    if (modalities.some(expected => !currentModalities.some(row => row.id === expected.id && row.name === expected.nome))) {
        throw new DemoError('O catálogo base precisa conter as sete modalidades versionadas.')
    }
    const current = await tx.activity.findMany({
        where: {
            OR: [{ id: { in: required.map(row => row.id) } }, ...additions.map(row => ({
                origin: 'PADRAO', modalityId: row.modalidadeId, name: { equals: row.nome, mode: 'insensitive' }
            }))]
        },
        include: { fieldDefinition: true }
    })
    const byId = new Map(current.map(row => [row.id, row]))
    const missing = []
    const catalog = required.map(row => {
        const stored = byId.get(row.id)
        if (additionIds.has(row.id)) {
            const parsed = definirCamposSchema.parse({ campos: row.campos }).campos
            const candidate = {
                id: row.id, name: row.nome, description: row.descricao, modalityId: row.modalidadeId,
                origin: 'PADRAO', professionalId: null, mediaUrl: null, muscleGroup: null,
                fieldDefinition: { fields: parsed }
            }
            if (current.some(item => item.id !== row.id && item.modalityId === row.modalidadeId &&
                item.name.toLocaleLowerCase('pt-BR') === row.nome.toLocaleLowerCase('pt-BR'))) {
                throw new DemoError('Colisão por nome na modalidade para a atividade ' + row.nome + '.')
            }
            if (!stored) missing.push(candidate)
            else if (stored.name !== row.nome || stored.origin !== 'PADRAO' || stored.professionalId !== null ||
                stored.modalityId !== row.modalidadeId || !isDeepStrictEqual(stored.fieldDefinition?.fields, parsed)) {
                throw new DemoError('ID já ocupado ou definição divergente no catálogo: ' + row.nome + '.')
            }
            return stored ?? candidate
        }
        if (!stored?.fieldDefinition || stored.origin !== 'PADRAO' || stored.professionalId !== null || stored.modalityId !== row.modalidadeId) {
            throw new DemoError('Atividade padrão ou métricas ausentes no catálogo base: ' + row.nome + '.')
        }
        return stored
    })
    const supported = new Map(catalog.map(row => [row.id, row]))
    const signatures = new Set()
    for (const { id, ...model } of official) {
        createTemplateSchema.parse(model)
        if (signatures.has(id)) throw new DemoError('ID de modelo oficial duplicado: ' + id + '.')
        signatures.add(id)
        const unique = new Set()
        for (const [i, item] of model.atividades.entries()) {
            const a = supported.get(item.atividadeId)
            if (!a || a.modalityId !== model.modalidadeId || unique.has(a.id) || item.ordem !== i + 1) {
                throw new DemoError('Atividade, modalidade ou ordem inválida no modelo oficial ' + id + '.')
            }
            unique.add(a.id)
            validateActivityPrescription(a.id, { atividadeId: a.id, campos: a.fieldDefinition.fields }, item.valores, item.valores !== undefined)
        }
    }
    return { catalog, modalities: currentModalities, missing }
}

export async function insertCatalog(tx, additions) {
    const activity = await tx.activity.createMany({
        data: additions.map(({ fieldDefinition, ...row }) => row)
    })
    const definitions = await tx.activityFieldDefinition.createMany({
        data: additions.map(row => ({ activityId: row.id, fields: row.fieldDefinition.fields }))
    })
    return { activities: activity.count, definitions: definitions.count }
}
