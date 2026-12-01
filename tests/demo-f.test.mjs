import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { catalogFiles } from '../scripts/demo/catalog.mjs'
import { createPlan, dayMs, requiredActivities } from '../scripts/demo/plan.mjs'
import { withSessionTiming } from '../dist/modules/sessions/session-timing.js'
import { validateActivityPrescription } from '../dist/modules/configuracoes-atividades/validate-prescription.js'

const files = await catalogFiles()
const definitions = new Map(JSON.parse(await readFile(new URL('../data/campos-configuracao-atividades.json', import.meta.url)))
    .map(row => [row.atividadeId, row.campos]))
const names = new Set(requiredActivities())
const source = [...files.base, ...files.additions].map(row => ({
    id: row.id, name: row.nome, modalityId: row.modalidadeId, origin: row.origem ?? 'PADRAO',
    mediaUrl: row.midiaUrl, fieldDefinition: { fields: row.campos ?? definitions.get(row.id) }
}))
const modality = files.modalities.map(row => ({ id: row.id, name: row.nome }))
const base = new Date('2026-11-30T00:00:00Z')
const make = (date = base) => createPlan(date, modality, source.filter(row => names.has(row.name)), files.official)
const plan = make()

test('demonstração reproduz contas, 356 sessões, 96 pesagens e referências multimodais', () => {
    assert.deepEqual(make(), plan)
    assert.notEqual(make(new Date(base.getTime() - dayMs)).users[0].id, plan.users[0].id)
    assert.equal(plan.users.length, 10)
    assert.equal(plan.links.length, 8)
    assert.equal(plan.programs.length, 22)
    assert.equal(plan.weights.length, 96)
    assert.equal(plan.sessions.length, 356)
    assert.equal(plan.templates.length, 17)
    assert.equal(plan.profiles.length, 7)
    assert.ok(plan.users.every(row => row.email.endsWith('@deshi.test') && !row.passwordHash))
    const references = {
        lucas: [30, 35, 37.5, 37.5, 42.5, 40, 47.5, 52.5],
        pedro: [70, 80, 85, 95, 75, 90, 100, 110],
        beatriz: [3, 4, 4, 5],
        gabriel: [125, 110, 97, 92],
        camila: [600, 850, 800, 1400],
        bruno: [45, 62, 58, 80],
        juliana: [1080, 1500, 1380, 2100]
    }
    const sessions = new Map(plan.sessions.map(row => [row.id, row]))
    for (const [student, expected] of Object.entries(references)) {
        const observed = plan.scenarios[student].series.map(({ id, metric }) => {
            const session = sessions.get(id)
            const first = session.activities[0]
            const rows = first.execution.series ?? [first.execution.unit]
            if (metric === 'rounds') return rows.length
            if (metric === 'descansoSegundos') {
                const rest = rows.flatMap(row => row.restMs === undefined ? [] : [row.restMs])
                return rest.reduce((sum, value) => sum + value, 0) / rest.length / 1000
            }
            if (metric === 'cargaKg') return Math.max(...rows.map(row => row.values[metric]))
            return rows[0].values[metric]
        })
        assert.deepEqual(observed, expected, student)
    }
    const pedro = plan.scenarios.pedro.series.map(x => sessions.get(x.id))
    assert.deepEqual(new Set(pedro.map(row => row.programVersion)), new Set([1, 2]))
    assert.notEqual(pedro[0].activities[0].prescribed.repeticoes, pedro.at(-1).activities[0].prescribed.repeticoes)
})

test('tempos persistíveis geram a distribuição exata sem descanso depois da última unidade', () => {
    assert.ok(plan.sessions.some(session => session.status === 'INTERRUPTED'))
    assert.ok(plan.sessions.some(session => session.pausedDurationMs > 0))
    assert.ok(plan.sessions.some(session => session.activities.some(a => a.timeTracking.pauseIntervals.length)))
    assert.ok(plan.sessions.some(session => session.activities.some(a => a.status === 'INCOMPLETE')))
    for (const session of plan.sessions) {
        assert.ok(session.startedAt >= new Date(base - 120 * dayMs))
        assert.ok(session.finishedAt > session.startedAt && session.finishedAt < base)
        const { timing } = withSessionTiming(session)
        assert.equal(timing.coverage, 'intervals')
        assert.equal(Object.values(timing.distribution).reduce((sum, n) => sum + n, 0), timing.elapsedMs)
        for (const activity of session.activities) {
            const rows = activity.execution?.series ?? (activity.execution?.unit ? [activity.execution.unit] : [])
            assert.equal(rows.at(-1)?.restEndedAt, undefined)
            for (const unit of rows) {
                assert.ok(unit.durationMs > 0 && unit.durationMs <= unit.executedAt - unit.startedAt)
                assert.ok(unit.restMs === undefined || unit.restEndedAt > unit.executedAt)
            }
        }
    }
})

test('modelos multimodais têm atividades distintas e prescrições verificadas pelas definições existentes', () => {
    const indexed = new Map(source.map(row => [row.id, row]))
    const count = new Map()
    for (const model of files.official) {
        count.set(model.modalidadeId, (count.get(model.modalidadeId) ?? 0) + 1)
        assert.equal(new Set(model.atividades.map(row => row.atividadeId)).size, model.atividades.length)
        for (const [i, row] of model.atividades.entries()) {
            const activity = indexed.get(row.atividadeId)
            assert.equal(activity.origin, 'PADRAO')
            assert.equal(activity.modalityId, model.modalidadeId)
            assert.equal(row.ordem, i + 1)
            validateActivityPrescription(activity.id, { atividadeId: activity.id, campos: activity.fieldDefinition.fields }, row.valores, Boolean(row.valores))
        }
    }
    assert.deepEqual([...count.values()], [6, 3, 3, 3, 3, 3, 3])
    assert.ok(files.additions.every(row => !row.midiaUrl))
})
