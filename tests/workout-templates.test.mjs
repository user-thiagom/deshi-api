import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import Fastify from 'fastify'
import jwt from 'jsonwebtoken'
import official from '../dist/modules/workout-templates/official-templates.json' with { type: 'json' }
import { definirCamposSchema } from '../dist/modules/configuracoes-atividades/configuracoes-atividades.schema.js'
import { createTemplateSchema } from '../dist/modules/workout-templates/workout-template.schema.js'

async function readCatalog(file) {
    return JSON.parse(await readFile(new URL(`../data/${file}.json`, import.meta.url), 'utf8'))
}

test('os seis modelos oficiais têm atividades padrão, ordenadas, com métricas válidas e metas em aberto', async () => {
    const [activities, modalities, fields] = await Promise.all([
        readCatalog('atividades'), readCatalog('modalidades'), readCatalog('campos-configuracao-atividades')
    ])
    assert.deepEqual(official.map(({ nome }) => nome),
        ['Corpo inteiro', 'Membros superiores', 'Membros inferiores', 'Empurrar', 'Puxar', 'Pernas'])
    assert.equal(new Set(official.map(({ id }) => id)).size, official.length)
    for (const { id, ...model } of official) {
        createTemplateSchema.parse(model)
        assert.equal(modalities.find(item => item.id === model.modalidadeId)?.nome, 'Musculação')
        model.atividades.forEach(({ atividadeId, ordem, valores }, index) => {
            const activity = activities.find(item => item.id === atividadeId)
            assert.equal(activity?.origem, 'PADRAO')
            assert.equal(activity?.modalidadeId, model.modalidadeId)
            assert.equal(ordem, index + 1)
            assert.equal(valores, undefined)
            assert.ok(definirCamposSchema.safeParse({ campos: fields.find(item => item.atividadeId === atividadeId)?.campos }).success)
        })
    }
})

test('contrato e atomicidade dos modelos com PostgreSQL descartável', { skip: !process.env.DESHI_TEMPLATE_TEST_CLIENT }, async (suite) => {
    const url = new URL(process.env.DESHI_TEMPLATE_TEST_DB)
    assert.equal(url.protocol, 'postgresql:')
    assert.equal(url.hostname, '127.0.0.1')
    assert.match(url.pathname, /^\/deshi_etapa_a(?:_\w+)?$/)
    assert.equal(url.search, '')
    process.env.NODE_ENV = 'test'
    process.env.DATABASE_URL = url.href
    process.env.JWT_SECRET = 'segredo-ficticio-comprido-apenas-para-testes-locais'
    const { PrismaClient } = await import(pathToFileURL(process.env.DESHI_TEMPLATE_TEST_CLIENT).href)
    const db = new PrismaClient({ datasourceUrl: url.href })
    globalThis.deshiPrisma = db
    const { workoutTemplateRoutes } = await import('../dist/modules/workout-templates/workout-template.routes.js')
    const { programRoutes } = await import('../dist/modules/programs/program.routes.js')
    const { atividadeRoutes } = await import('../dist/modules/atividades/atividades.routes.js')
    const { WorkoutTemplateRepository } = await import('../dist/modules/workout-templates/workout-template.repository.js')
    const app = Fastify()
    suite.after(async () => { await app.close(); await db.$disconnect() })
    await app.register(workoutTemplateRoutes)
    await app.register(programRoutes)
    await app.register(atividadeRoutes)

    const [owner, other, student] = await Promise.all(['PROFESSIONAL', 'PROFESSIONAL', 'STUDENT'].map(profile => {
        const id = randomUUID()
        return db.user.create({ data: { id, name: profile, email: id + '@test.local', passwordHash: 'ficticio', profile } })
    }))
    const gym = official[0].modalidadeId
    const yoga = (await readCatalog('modalidades')).find(({ nome }) => nome === 'Yoga').id
    const firstId = randomUUID()
    const fields = [{ chave: 'series', tipo: 'inteiro', obrigatorio: true, max: 8 }, { chave: 'repeticoes', tipo: 'inteiro', obrigatorio: true }]
    for (const [id, name] of [[gym, 'Musculação'], [yoga, 'Yoga']]) {
        await db.modality.upsert({ where: { id }, create: { id, name }, update: {} })
    }
    const ownId = randomUUID()
    const alienId = randomUUID()
    for (const [id, professionalId, modalityId] of [[firstId, null, gym], [ownId, owner.id, gym], [alienId, other.id, yoga]]) {
        await db.activity.upsert({
            where: { id }, update: {}, create: {
                id, name: 'Fixture', professionalId, modalityId, origin: professionalId ? 'PERSONALIZADA' : 'PADRAO',
                fieldDefinition: { create: { fields } }
            }
        })
    }
    await db.professionalModality.create({ data: { professionalId: owner.id, modalityId: gym } })
    await db.link.create({ data: { id: randomUUID(), professionalId: owner.id, studentId: student.id, status: 'ATIVO' } })
    function call(method, path, payload, actor = owner) {
        const authorization = actor && 'Bearer ' + jwt.sign({ userId: actor.id, jti: randomUUID() }, process.env.JWT_SECRET, { expiresIn: 600 })
        return app.inject({ method, url: path, payload, headers: authorization ? { authorization } : {} })
    }

    const path = '/modelos-treino'
    const payload = { nome: 'Modelo misto', descricao: 'Teste', modalidadeId: gym, atividades: [
        { atividadeId: firstId, ordem: 1 }, { atividadeId: ownId, ordem: 2, valores: { series: 3 } }
    ] }
    const created = await call('POST', path, payload)
    assert.equal(created.statusCode, 201, created.body)
    const own = created.json()
    const detail = path + '/' + own.id
    assert.equal(Object.hasOwn(own, 'alunoId'), false)
    assert.deepEqual(own.atividades.map(({ valores }) => valores), [undefined, { series: 3 }])
    assert.equal((await call('GET', path)).json()[0].quantidadeAtividades, 2)
    assert.equal((await call('GET', path, undefined, other)).json().length, 0)
    assert.equal((await call('GET', detail, undefined, other)).statusCode, 404)
    assert.equal((await call('PUT', detail, { ...payload, atualizadoEm: own.atualizadoEm }, other)).statusCode, 404)
    assert.equal((await call('GET', path + '/oficiais', undefined, student)).statusCode, 403)
    assert.equal((await call('GET', path, undefined, null)).statusCode, 401)
    assert.equal((await call('GET', path + '/oficiais')).json().length, 6)
    assert.equal((await call('GET', path + '/oficiais/corpo-inteiro')).json().atividades.length, 5)

    assert.equal((await call('POST', path, { ...payload, modalidadeId: yoga })).statusCode, 404)
    assert.equal((await call('POST', path, { ...payload, atividades: [{ atividadeId: alienId, ordem: 1 }] })).statusCode, 404)
    assert.equal((await call('POST', path, { ...payload, atividades: [{ atividadeId: ownId, ordem: 1, valores: { series: 99 } }] })).statusCode, 400)
    assert.equal((await call('POST', path, { ...payload, atividades: [...payload.atividades, { atividadeId: ownId, ordem: 3 }] })).statusCode, 400)
    assert.equal((await call('POST', path, { ...payload, atividades: [payload.atividades[0], { atividadeId: ownId, ordem: 1 }] })).statusCode, 400)
    const activityPath = '/atividades/' + ownId
    const changeModality = { nome: 'Atividade particular', modalidadeId: yoga }
    assert.equal((await call('PUT', activityPath, changeModality)).statusCode, 409)

    const programBody = { alunoId: student.id, nome: 'Programa independente', modalidadeId: gym,
        atividades: [{ atividadeId: firstId, ordem: 1, valores: { series: 2, repeticoes: 8 } }] }
    assert.equal((await call('POST', '/programas', { ...programBody, atividades: [payload.atividades[1]] })).statusCode, 400)
    const program = await call('POST', '/programas', programBody)
    assert.equal(program.statusCode, 201, program.body)
    assert.equal(program.json().version, 1)

    const updated = await Promise.all(['Primeira edição', 'Segunda edição'].map(nome =>
        call('PUT', detail, { ...payload, nome, atualizadoEm: own.atualizadoEm })))
    assert.deepEqual(updated.map(result => result.statusCode).sort(), [200, 409])
    const winner = updated.find(result => result.statusCode === 200).json()
    const repository = new WorkoutTemplateRepository(db)
    const invalid = { ...payload, nome: 'Alteração a reverter', atividades: [{ atividadeId: randomUUID(), ordem: 1 }] }
    await assert.rejects(repository.update(owner.id, own.id, new Date(winner.atualizadoEm), invalid), { code: 'P2003' })
    await assert.rejects(repository.create(owner.id, invalid), { code: 'P2003' })
    await assert.rejects(repository.create(owner.id, {
        ...payload, atividades: [{ atividadeId: firstId, ordem: 1 }, { atividadeId: ownId, ordem: 1 }]
    }), { code: 'P2002' })
    await assert.rejects(repository.create(owner.id, {
        ...payload, atividades: [{ atividadeId: firstId, ordem: 1 }, { atividadeId: firstId, ordem: 2 }]
    }), { code: 'P2002' })
    assert.equal(await db.workoutTemplate.count({ where: { professionalId: owner.id } }), 1)
    assert.deepEqual((await call('GET', detail)).json(), winner)

    assert.equal((await call('POST', detail + '/arquivar', { atualizadoEm: own.atualizadoEm })).statusCode, 409)
    assert.equal((await call('POST', detail + '/arquivar', { atualizadoEm: winner.atualizadoEm })).statusCode, 204)
    assert.equal((await call('GET', detail)).statusCode, 404)
    assert.equal((await call('GET', path)).json().length, 0)
    assert.equal((await call('PUT', activityPath, changeModality)).statusCode, 200)
    assert.deepEqual((await call('GET', '/programas/' + program.json().id)).json().atividades, program.json().atividades)
})
