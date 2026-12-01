import assert from 'node:assert/strict'
import test from 'node:test'
import { Writable } from 'node:stream'
import { Prisma } from '@prisma/client'
import Fastify from 'fastify'
import jwt from 'jsonwebtoken'

process.env.NODE_ENV = 'test'
process.env.JWT_SECRET = 'hotfix-e1-test-only'
process.env.DATABASE_URL = 'postgresql://127.0.0.1:1/deshi_fixture'

const owner = '758cf019-b1c7-43bc-98b4-d455b022112c'
const modality = '391e0e95-27ea-4835-a5fc-4b43fec09dcb'
const nextModality = '94dc1844-242d-457d-a67a-c88d5e1488c0'
const activity = '2413fd6b-971d-4421-b71c-7dcf91d57c6b'
const internalMessage = 'Invalid prisma invocation: private schema and SQL diagnostic'
const missing = code => new Prisma.PrismaClientKnownRequestError(internalMessage, {
    code, clientVersion: Prisma.prismaVersion.client
})

let templateFailure = missing('P2021')
let profileFailure = missing('P2022')
let permissionFailure = null
let writes = 0
globalThis.deshiPrisma = {
    revokedToken: { findFirst: async () => null },
    user: { findUnique: async ({ where }) => {
        if (permissionFailure) throw permissionFailure
        return { id: where.id, profile: where.id === owner ? 'PROFESSIONAL' : 'STUDENT' }
    } },
    professionalModality: { findUnique: async () => ({}) },
    modality: { findMany: async () => [{ id: nextModality, name: 'Yoga' }] },
    workoutTemplate: { findMany: async () => {
        if (templateFailure) throw templateFailure
        return []
    } },
    prescriptionProfile: { findMany: async () => {
        if (profileFailure) throw profileFailure
        return []
    } },
    activity: {
        findMany: async () => [],
        findUnique: async () => ({ id: activity, name: 'Fixture', origin: 'PERSONALIZADA', professionalId: owner, modalityId: modality }),
        updateMany: async () => { writes++; return { count: 1 } }
    },
    programActivity: { findFirst: async () => null },
    sessionActivity: { findFirst: async () => null },
    workoutTemplateActivity: { findFirst: async () => { throw missing('P2021') } }
}

test('listas de modelos e perfis preservam falha, recuperação e permissões sem expor o Prisma', async suite => {
    const log = []
    const stream = new Writable({ write(chunk, _encoding, done) {
        log.push(JSON.parse(chunk.toString()))
        done()
    } })
    const app = Fastify({ logger: { level: 'error', stream } })
    suite.after(() => app.close())
    await app.register((await import('../dist/modules/workout-templates/workout-template.routes.js')).workoutTemplateRoutes)
    await app.register((await import('../dist/modules/prescription-profiles/prescription-profile.routes.js')).prescriptionProfileRoutes)
    await app.register((await import('../dist/modules/atividades/atividades.routes.js')).atividadeRoutes)

    function headers(userId) {
        return { authorization: 'Bearer ' + jwt.sign({ userId, jti: 'fixture' }, process.env.JWT_SECRET, { expiresIn: 300 }) }
    }
    const models = '/modelos-treino'
    const profiles = '/perfis-prescricao?modalidadeId=' + modality
    const get = (url) => app.inject({ method: 'GET', url, headers: headers(owner) })
    const assertFailure = (response, code, message) => {
        assert.equal(response.statusCode, code)
        assert.deepEqual(response.json(), { message })
    }

    assert.equal((await app.inject({ url: models })).statusCode, 401)
    assert.equal((await app.inject({ url: models, headers: headers(activity) })).statusCode, 403)
    assert.equal((await get('/perfis-prescricao')).statusCode, 400)
    assert.equal((await app.inject({
        method: 'POST', url: models, headers: { ...headers(owner), 'content-type': 'application/json' },
        payload: '{'
    })).statusCode, 400)
    const official = await get(models + '/oficiais')
    assert.equal(official.statusCode, 200)
    assert.equal(official.json().length, 6)
    assert.equal((await get(models + '/oficiais/boxe-tecnica')).statusCode, 404)
    assert.equal((await get(models + '/oficiais/inexistente')).statusCode, 404)
    assertFailure(await get(models), 503, 'Não foi possível concluir a operação com o modelo. Tente novamente.')
    assertFailure(await get(profiles), 503, 'Não foi possível concluir a operação com o perfil de prescrição. Tente novamente.')

    const edit = await app.inject({
        method: 'PUT', url: '/atividades/' + activity, headers: headers(owner),
        payload: { nome: 'Fixture', modalidadeId: nextModality }
    })
    assertFailure(edit, 503, 'Não foi possível atualizar a atividade. Tente novamente.')
    assert.equal(writes, 0)

    permissionFailure = missing('P1001')
    assertFailure(await get(models), 503, 'Não foi possível concluir a operação com o modelo. Tente novamente.')
    permissionFailure = null

    templateFailure = new Error(internalMessage)
    assertFailure(await get(models), 500, 'Não foi possível concluir a operação com o modelo. Tente novamente.')
    templateFailure = profileFailure = null
    for (const url of [models, profiles]) {
        const response = await get(url)
        assert.equal(response.statusCode, 200)
        assert.deepEqual(response.json(), [])
    }
    assert.deepEqual(log.map(({ route, prismaCode }) => [route, prismaCode]), [
        [models, 'P2021'], ['/perfis-prescricao', 'P2022'], ['/atividades/:id', 'P2021'], [models, 'P1001'], [models, undefined]
    ])
    assert.ok(log.every(({ reqId }) => reqId))
    assert.ok(!JSON.stringify(log).includes(internalMessage))
})
