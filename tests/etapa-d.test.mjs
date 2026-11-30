import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import Fastify from 'fastify'
import jwt from 'jsonwebtoken'
import { sessionHistoryQuery } from '../dist/modules/sessions/session-history-query.js'
import { sessionTiming } from '../dist/modules/sessions/session-timing.js'

test('período é semiaberto e os escopos de autorização não são parâmetros do cliente', () => {
    const from = '2026-01-01T00:00:00Z'
    const to = '2026-02-01T00:00:00Z'
    assert.deepEqual(sessionHistoryQuery.parse({ from, to }), { from: new Date(from), to: new Date(to) })
    assert.equal(sessionHistoryQuery.safeParse({ from: to, to: from }).success, false)
    assert.equal(sessionHistoryQuery.safeParse({ professionalId: 'outro' }).success, false)
})

test('linha do tempo usa a mesma precedência de pausa geral sobre descanso', () => {
    const at = n => new Date(n * 1000)
    const stamp = (start, end) => ({ startedAt: at(start), endedAt: at(end) })
    const result = sessionTiming({
        startedAt: at(0), finishedAt: at(100), status: 'COMPLETED', pausedDurationMs: 10000,
        sessionPauseIntervals: [stamp(40, 50)], activities: [{
            activityId: 'a', status: 'COMPLETED', timeTracking: {
                activeIntervals: [stamp(10, 25), stamp(60, 85)], restIntervals: [stamp(25, 60)], pauseIntervals: [],
            }
        }]
    })
    assert.deepEqual(result.activities[0].timeline.map(({kind,durationMs}) => [kind,durationMs]),
        [['activeMs',15000],['restMs',15000],['generalPauseMs',10000],['restMs',10000],['activeMs',25000]])
    assert.equal(result.distribution.activeMs, 40000)
    assert.equal(result.distribution.restMs, 25000)
    assert.equal(Object.values(result.distribution).reduce((sum,value) => sum+value),100000)
})

test('históricos, resultados e pesagens preservam os escopos de acesso', { skip: !process.env.DESHI_ETAPA_D_TEST_CLIENT }, async (suite) => {
    const url = new URL(process.env.DESHI_ETAPA_D_TEST_DB)
    assert.equal(url.protocol,'postgresql:')
    assert.equal(url.hostname,'127.0.0.1')
    assert.match(url.pathname,/^\/deshi_etapa_d(?:_\w+)?$/)
    assert.equal(url.search,'')
    process.env.NODE_ENV = 'test'
    process.env.DATABASE_URL = url.href
    process.env.JWT_SECRET = 'isolado-fixture-etapa-d'
    const { PrismaClient } = await import(pathToFileURL(process.env.DESHI_ETAPA_D_TEST_CLIENT).href)
    const db = new PrismaClient({ datasourceUrl: url.href })
    globalThis.deshiPrisma = db
    const { sessionRoutes } = await import('../dist/modules/sessions/sessions.routes.js')
    const { userRoutes } = await import('../dist/modules/users/users.routes.js')
    const app = Fastify()
    suite.after(async () => { await app.close(); await db.$disconnect() })
    await app.register(sessionRoutes)
    await app.register(userRoutes)
    const [coach, stranger, learner, otherLearner] = await Promise.all(['PROFESSIONAL', 'PROFESSIONAL', 'STUDENT', 'STUDENT'].map(profile => {
        const id = randomUUID()
        return db.user.create({ data: { id, profile, name: profile, email: id + '@test.local', passwordHash: 'ficticio' } })
    }))
    const link = await db.link.create({ data: { id: randomUUID(), studentId: learner.id, professionalId: coach.id, status: 'ATIVO' } })
    const modalityId = 'd1b10e90-8d5c-4ad3-9d68-000000000001'
    const activityId = 'a7101d90-8d5c-4ad3-9d68-000000000001'
    await db.modality.upsert({ where: { id: modalityId }, update: {}, create: { id: modalityId, name: 'Musculação' } })
    await db.activity.upsert({ where: { id: activityId }, update: {}, create: { id: activityId, name: 'Agachamento livre', origin: 'PADRAO', modalityId } })
    async function session(owner, student, day) {
        return db.workoutSession.create({ data: {
            id: randomUUID(), studentId: student.id, professionalId: owner.id, status: 'COMPLETED', legacyProgramId: 'legado',
            startedAt: new Date(Date.UTC(2026,0,day)), finishedAt: new Date(Date.UTC(2026,0,day,0,10)),
            activities: { create: [{ activityId, order: 1, status: 'COMPLETED', observations: [], prescribed: { series: 2 } }] }
        } })
    }
    const earlier = await session(coach,learner,1)
    const selected = await session(coach,learner,2)
    const foreign = await session(stranger,learner,2)
    await session(coach,otherLearner,2)
    const studentHistory = '/sessions/history'
    const coachHistory = '/students/' + learner.id + '/sessions/history'
    async function request(status, actor, method, path, payload) {
        const response = await app.inject({ method, url:path, payload, headers: { authorization: 'Bearer ' +
            jwt.sign({ userId:actor.id, jti:randomUUID() }, process.env.JWT_SECRET, { expiresIn:600 }) } })
        assert.equal(response.statusCode,status,response.body)
        return response.body ? response.json() : undefined
    }
    const filter = '?from=2026-01-02T00:00:00Z&to=2026-01-03T00:00:00Z&activityId=' + activityId + '&programId=legado'
    assert.deepEqual(new Set((await request(200,learner,'GET',studentHistory+filter)).map(item=>item.id)), new Set([selected.id,foreign.id]))
    assert.deepEqual((await request(200,coach,'GET',coachHistory+filter)).map(item=>item.id),[selected.id])
    assert.deepEqual((await request(200,stranger,'GET',coachHistory+filter)).map(item=>item.id),[foreign.id])
    assert.equal((await request(200,coach,'GET',coachHistory+'?activityId='+randomUUID())).length,0)
    assert.equal((await request(200,coach,'GET',coachHistory)).some(item=>item.id===earlier.id),true)
    await request(400,coach,'GET',coachHistory+'?studentId='+otherLearner.id)
    await request(404,otherLearner,'GET','/sessions/'+selected.id+'/state')
    await request(404,learner,'GET','/sessions/'+randomUUID()+'/state')
    await request(403,stranger,'GET','/sessions/'+selected.id+'/result')
    const legacyResult = await request(200,coach,'GET','/sessions/'+selected.id+'/result')
    assert.equal(legacyResult.programName,null)
    assert.equal(legacyResult.timing.coverage,'legacy-partial')
    assert.equal((await request(200,learner,'GET','/sessions/'+selected.id+'/state')).professionalName,coach.name)

    const body = '/users/me/body-metrics'
    const coachBody = '/students/'+learner.id+'/body-metrics'
    await request(200,learner,'PUT',body,{ weightKg:72.5, heightCm:175 })
    await request(200,learner,'PUT',body,{ weightKg:71.7, heightCm:175 })
    assert.deepEqual((await request(200,coach,'GET',coachBody)).history.map(item=>item.weightKg),[72.5,71.7])
    await request(404,stranger,'GET',coachBody)
    await db.link.update({ where: { id:link.id }, data: { status:'RECUSADO' } })
    await request(404,coach,'GET',coachBody)
    await request(200,coach,'GET','/sessions/'+selected.id+'/result')
    assert.deepEqual((await request(200,coach,'GET',coachHistory+filter)).map(item=>item.id),[selected.id])
})
