import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import Fastify from 'fastify'
import jwt from 'jsonwebtoken'
import { createProfileSchema } from '../dist/modules/prescription-profiles/prescription-profile.schema.js'

const read = async file => JSON.parse(await readFile(new URL(`../data/${file}.json`, import.meta.url), 'utf8'))
const target = { series: 2, repeticoes: 5, cargaKg: 0, rounds: 2, duracaoRoundSegundos: 1, descansoSegundos: 1,
    duracaoSegundos: 5, distanciaMetros: 25, quantidade: 2 }

test('esquema dos perfis valida tipo, conjunto não vazio, propriedade derivada e carga individual', () => {
    const input = { nome: 'Minhas metas', modalidadeId: randomUUID(), valores: { descansoSegundos: 0 } }
    assert.equal(createProfileSchema.safeParse(input).success, true)
    for (const values of [{}, { cargaKg: 0 }, { distanciaMetros: -1 }, { quantidade: 1.5 }, { rep: 5 }]) {
        assert.equal(createProfileSchema.safeParse({ ...input, valores: values }).success, false)
    }
    assert.equal(createProfileSchema.safeParse({ ...input, profissionalId: randomUUID() }).success, false)
})

test('perfis e sessões reais no PostgreSQL descartável', { skip: !process.env.DESHI_ETAPA_B_TEST_CLIENT }, async (suite) => {
    const url = new URL(process.env.DESHI_ETAPA_B_TEST_DB)
    assert.equal(url.protocol, 'postgresql:')
    assert.equal(url.hostname, '127.0.0.1')
    assert.match(url.pathname, /^\/deshi_etapa_b(?:_\w+)?$/)
    assert.equal(url.search, '')
    process.env.NODE_ENV = 'test'
    process.env.DATABASE_URL = url.href
    process.env.JWT_SECRET = 'segredo-de-fixture-apenas-local-etapa-b'
    const { PrismaClient } = await import(pathToFileURL(process.env.DESHI_ETAPA_B_TEST_CLIENT).href)
    const db = new PrismaClient({ datasourceUrl: url.href })
    globalThis.deshiPrisma = db
    const { prescriptionProfileRoutes } = await import('../dist/modules/prescription-profiles/prescription-profile.routes.js')
    const { programRoutes } = await import('../dist/modules/programs/program.routes.js')
    const { sessionRoutes } = await import('../dist/modules/sessions/sessions.routes.js')
    const app = Fastify()
    suite.after(async () => { await app.close(); await db.$disconnect() })
    await app.register(prescriptionProfileRoutes)
    await app.register(programRoutes)
    await app.register(sessionRoutes)
    const [owner, other, student, outsider] = await Promise.all(['PROFESSIONAL', 'PROFESSIONAL', 'STUDENT', 'STUDENT'].map(profile => {
        const id = randomUUID()
        return db.user.create({ data: { id, name: profile, email: id + '@test.local', passwordHash: 'ficticio', profile } })
    }))
    function call(actor, method, path, payload) {
        const authorization = actor && 'Bearer ' + jwt.sign({ userId: actor.id, jti: randomUUID() }, process.env.JWT_SECRET, { expiresIn: 600 })
        return app.inject({ method, url: path, payload, headers: authorization ? { authorization } : {} })
    }
    async function expect(status, actor, method, path, payload) {
        const res = await call(actor, method, path, payload)
        assert.equal(res.statusCode, status, res.body)
        return res.body ? res.json() : undefined
    }
    const [modalities, activities, definitions] = await Promise.all([read('modalidades'), read('atividades'), read('campos-configuracao-atividades')])
    const catalog = new Map(activities.map(row => [row.id, row]))
    const representatives = new Map()
    for (const { atividadeId, campos } of definitions) {
        const activity = catalog.get(atividadeId)
        const signature = campos.map(field => field.chave + (field.obrigatorio ? '*' : '')).sort().join(',')
        const key = [activity.modalidadeId, signature].join(':')
        if (!representatives.has(key)) representatives.set(key, { activity, campos })
    }
    assert.equal(representatives.size, 9)
    for (const { id, nome } of modalities) {
        await db.modality.upsert({ where: { id }, create: { id, name: nome }, update: {} })
        await db.professionalModality.createMany({ data: [owner, other].map(actor => ({ professionalId: actor.id, modalityId: id })) })
    }
    await db.link.create({ data: { id: randomUUID(), professionalId: owner.id, studentId: student.id, status: 'ATIVO' } })
    for (const { activity, campos } of representatives.values()) {
        const values = { name: activity.nome, origin: 'PADRAO', modalityId: activity.modalidadeId, mediaUrl: activity.midiaUrl ?? null }
        await db.activity.upsert({ where: { id: activity.id }, create: { id: activity.id, ...values }, update: values })
        await db.activityFieldDefinition.upsert({ where: { activityId: activity.id }, create: { activityId: activity.id, fields: campos }, update: { fields: campos } })
    }

    await suite.test('perfis por modalidade, isolamento e revisão concorrente', async () => {
        const gym = modalities.find(({ nome }) => nome === 'Musculação').id
        const yoga = modalities.find(({ nome }) => nome === 'Yoga').id
        const path = '/perfis-prescricao'
        const input = { nome: 'Intervalos', modalidadeId: gym, valores: { series: 2, descansoSegundos: 0 } }
        const profile = await expect(201, owner, 'POST', path, input)
        assert.equal((await expect(200, owner, 'GET', path + '?modalidadeId=' + gym))[0].id, profile.id)
        assert.deepEqual(await expect(200, other, 'GET', path + '?modalidadeId=' + gym), [])
        assert.deepEqual(await expect(200, owner, 'GET', path + '?modalidadeId=' + yoga), [])
        await expect(403, student, 'GET', path + '?modalidadeId=' + gym)
        await expect(401, null, 'GET', path + '?modalidadeId=' + gym)
        await expect(400, owner, 'POST', path, { ...input, modalidadeId: yoga })
        await expect(400, owner, 'POST', path, { ...input, valores: { series: 101 } })
        await expect(404, other, 'PUT', path + '/' + profile.id, { nome: input.nome, valores: input.valores, atualizadoEm: profile.atualizadoEm })
        const revision = { atualizadoEm: profile.atualizadoEm, valores: { descansoSegundos: 5 } }
        const results = await Promise.all(['A', 'B'].map(nome => call(owner, 'PUT', path + '/' + profile.id, { ...revision, nome })))
        assert.deepEqual(results.map(r => r.statusCode).sort(), [200, 409])
        const saved = results.find(r => r.statusCode === 200).json()
        await expect(404, other, 'DELETE', path + '/' + profile.id + '?atualizadoEm=' + saved.atualizadoEm)
        await expect(409, owner, 'DELETE', path + '/' + profile.id + '?atualizadoEm=' + profile.atualizadoEm)
        await expect(204, owner, 'DELETE', path + '/' + profile.id + '?atualizadoEm=' + saved.atualizadoEm)
    })

    for (const { activity, campos } of representatives.values()) {
        await suite.test(`monta, executa e persiste ${activity.nome}`, async () => {
            const values = Object.fromEntries(campos.map(({ chave }) => [chave, target[chave]]))
            const payload = { alunoId: student.id, nome: 'Teste ' + activity.nome, modalidadeId: activity.modalidadeId,
                atividades: [{ atividadeId: activity.id, ordem: 1, valores: values }] }
            const program = await expect(201, owner, 'POST', '/programas', payload)
            const session = await expect(201, student, 'POST', '/sessions', { programId: program.id })
            const path = '/sessions/' + session.id
            const action = path + '/activities/' + activity.id
            const fields = await expect(200, student, 'GET', action + '/fields')
            assert.deepEqual(fields.campos.map(({ chave, obrigatorio }) => [chave, obrigatorio]), campos.map(({ chave, obrigatorio }) => [chave, obrigatorio]))
            await expect(404, outsider, 'GET', action + '/fields')
            await expect(200, student, 'POST', action + '/start')
            await expect(200, student, 'POST', action + '/pause')
            await expect(200, student, 'POST', action + '/resume')
            const execution = Object.fromEntries(Object.entries(values).filter(([key]) => !['series', 'rounds'].includes(key)))
            if (activity.nome === 'Postura da árvore') {
                await expect(200, student, 'POST', path + '/pause')
                await expect(409, student, 'POST', path + '/executions', { activityId: activity.id, values: execution, status: 'COMPLETED' })
                await expect(200, student, 'POST', path + '/resume')
            }
            await expect(400, student, 'POST', path + '/executions', { activityId: activity.id, values: { ...execution, proibida: 1 }, status: 'COMPLETED' })
            const count = values.series ?? values.rounds
            if (count) {
                await expect(200, student, 'POST', path + '/executions', { activityId: activity.id, values: execution, status: 'IN_PROGRESS', seriesNumber: 1, durationMs: 1000 })
                await expect(200, student, 'POST', action + '/rest/start')
                await expect(200, student, 'POST', action + '/rest/end')
            }
            await expect(200, student, 'POST', path + '/executions', { activityId: activity.id, values: execution, status: 'COMPLETED', ...(count && { seriesNumber: count }), comment: 'Registro local' })
            await expect(200, student, 'POST', path + '/finish')
            await expect(409, student, 'POST', path + '/executions', { activityId: activity.id, values: execution, status: 'COMPLETED' })
            const stored = await db.sessionActivity.findFirstOrThrow({ where: { sessionId: session.id } })
            assert.deepEqual(stored.prescribed?.values ?? stored.prescribed, values)
            const { descansoSegundos: _targetRest, ...manual } = execution
            assert.deepEqual(stored.execution.values, manual)
            assert.equal(stored.execution.comment, 'Registro local')
            assert.equal(stored.execution.series?.length, count)
            assert.equal(stored.timeTracking.activeStartedAt, undefined)
            assert.ok(stored.timeTracking.pauseIntervals[0].endedAt)
            const history = await expect(200, student, 'GET', '/sessions/history')
            assert.equal(history.find(entry => entry.id === session.id).status, 'COMPLETED')
        })
    }
})
