import test from 'node:test'
import assert from 'node:assert/strict'
import { expansionPlan } from '../scripts/demo-h/plan.mjs'
import { catalogFiles } from '../scripts/demo/catalog.mjs'
import media from '../data/catalogo-midia-h.json' with { type: 'json' }

const plan = await expansionPlan()

test('H mantém as identidades de F e prepara somente a próxima versão das 22 fichas', () => {
    assert.equal(plan.programs.length, 22)
    assert.equal(plan.templates.length, 17)
    assert.equal(plan.profiles.length, 7)
    assert.equal(plan.baseline.sessions.length, 356)
    assert.equal(plan.baseline.sessions.reduce((count, row) => count + row.activities.length, 0), 803)
    assert.equal(plan.baseline.weights.length, 96)
    const ranges = { lucas: [5,8], mariana: [5,8], pedro: [4,7], beatriz: [4,6],
        gabriel: [5,7], camila: [4,6], bruno: [4,6], juliana: [6,10] }
    const references = new Set(['Supino reto', 'Levantamento Terra', 'Circuito de burpees e agachamentos',
        'Sombra de boxe', 'Crawl de resistência', 'Saque', 'Saudação ao sol'])
    for (const { id, student, professionalId, studentId, before, after, modalityId } of plan.programs) {
        assert.equal(after.version, before.version + 1, id)
        assert.equal(after.name, before.name.replace(' · Demonstração', ''))
        const original = plan.baseline.programs.find(row => row.id === id)
        assert.equal(original.professionalId, professionalId)
        assert.equal(original.studentId, studentId)
        const [min, max] = ranges[student]
        assert.ok(after.items.length >= min && after.items.length <= max, after.name)
        for (const { activityId } of before.items) {
            if (id === plan.baseline.scenarios[student].programs[0].id && references.has(plan.byActivityId.get(activityId)?.name)) assert.ok(after.items.some(row => row.activityId === activityId))
        }
        for (const [order, row] of after.items.entries()) {
            assert.equal(row.order, order + 1)
            assert.equal(plan.byActivityId.get(row.activityId).modalityId, modalityId)
        }
    }
})

test('os 24 modelos publicados refletem o manifesto e as fontes de mídia têm identidade exata', async () => {
    assert.deepEqual((await catalogFiles()).official, plan.official)
    assert.equal(plan.official.length, 24)
    for (const { id, name, modalityId, sha256, source, licenseUrl } of media) {
        const activity = plan.source.find(row => row.id === id)
        assert.equal(activity.name, name)
        assert.equal(activity.modalityId, modalityId)
        assert.match(sha256, /^[a-f0-9]{64}$/)
        assert.ok([
            'commons.wikimedia.org', 'www.dvidshub.net', 'wger.de', 'www.flickr.com'
        ].includes(new URL(source).hostname))
        assert.ok([
            'creativecommons.org', 'www.dvidshub.net', 'www.nps.gov'
        ].includes(new URL(licenseUrl).hostname))
    }
    assert.equal(new Set(media.map(row => row.id)).size, media.length)
})

test('as séries de referência e versões legadas continuam no plano histórico de F', () => {
    const expected = { lucas: [30,35,37.5,37.5,42.5,40,47.5,52.5], pedro: [70,80,85,95,75,90,100,110],
        beatriz: [3,4,4,5], gabriel: [125,110,97,92], camila: [600,850,800,1400], bruno: [45,62,58,80],
        juliana: [1080,1500,1380,2100] }
    for (const [key, series] of Object.entries(expected)) {
        assert.deepEqual(plan.baseline.scenarios[key].series.map(item => item.value), series)
    }
    assert.deepEqual([...new Set(plan.baseline.scenarios.pedro.series.map(item => item.programVersion))], [1,2])
})
