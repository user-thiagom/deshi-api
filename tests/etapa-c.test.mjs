import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import Fastify from 'fastify'
import jwt from 'jsonwebtoken'
import { sessionTiming } from '../dist/modules/sessions/session-timing.js'
import { closeUnitRest } from '../dist/modules/sessions/session-units.js'

const date = seconds => new Date(seconds * 1000)
const interval = (start, end) => ({ startedAt: date(start), endedAt: date(end) })

test('distribuição não duplica pausa geral, atividades simultâneas, descanso ou transição', () => {
    const tracking = (active, rest = [], pause = []) => ({ activeIntervals: active, restIntervals: rest, pauseIntervals: pause })
    const session = {
        startedAt: date(0), finishedAt: date(50), status: 'COMPLETED', pausedDurationMs: 5000,
        sessionPauseIntervals: [interval(17, 22)], activities: [
            { activityId: 'A', status: 'COMPLETED', timeTracking: tracking([interval(5, 10), interval(23, 29)], [interval(10, 23)]) },
            { activityId: 'B', status: 'COMPLETED', timeTracking: tracking([interval(32, 40)], [], [interval(34, 36)]) },
            { activityId: 'C', status: 'INCOMPLETE', timeTracking: tracking([interval(37, 42)]) },
        ]
    }
    const result = sessionTiming(session)
    assert.equal(result.sessionActiveMs, 45000)
    assert.deepEqual(result.distribution, { generalPauseMs: 5000, activeMs: 21000, activityPauseMs: 0,
        restMs: 8000, transitionMs: 3000, unclassifiedMs: 13000 })
    assert.equal(Object.values(result.distribution).reduce((a,b) => a+b), result.elapsedMs)
    const legacy = sessionTiming({ startedAt: date(0), finishedAt: date(50), status: 'COMPLETED', activities: [] })
    assert.equal(legacy.coverage,'legacy-partial')
    assert.equal(legacy.sessionActiveMs, undefined)
    assert.equal(legacy.distribution.unclassifiedMs,50000)
    assert.equal(sessionTiming({ startedAt: date(0), status: 'COMPLETED', activities: [] }).elapsedMs, undefined)
})

test('descanso posterior mantém 70, 90, 110 segundos ou nenhuma meta e exclui a pausa geral', () => {
    for (const [actual, target] of [[70, 90], [90, 90], [110, 90], [90, undefined]]) {
        const unit = { number: 1, status: 'COMPLETED', executedAt: date(10), ...(target && { restRecommendedSeconds: target }) }
        const activity = {
            execution: { series: [unit] }, timeTracking: { restIntervals: [interval(10, 40), interval(60, actual + 30)] }
        }
        closeUnitRest(activity, date(actual + 30))
        assert.equal(unit.restMs, actual * 1000)
        assert.equal(unit.restRecommendedSeconds, target)
        closeUnitRest(activity, date(actual + 60))
        assert.equal(unit.restEndedAt.getTime(), date(actual + 30).getTime())
    }
})

const read = async file => JSON.parse(await readFile(new URL(`../data/${file}.json`, import.meta.url), 'utf8'))
const goals = { series: 2, repeticoes: 5, cargaKg: 0, rounds: 2, duracaoRoundSegundos: 1, descansoSegundos: 0,
    duracaoSegundos: 5, distanciaMetros: 25.5, quantidade: 2 }

test('transições, concorrência, snapshots e catálogo no PostgreSQL descartável',
    { skip: !process.env.DESHI_ETAPA_C_TEST_CLIENT }, async (suite) => {
    const url = new URL(process.env.DESHI_ETAPA_C_TEST_DB)
    assert.equal(url.protocol, 'postgresql:')
    assert.equal(url.hostname, '127.0.0.1')
    assert.match(url.pathname, /^\/deshi_etapa_c(?:_\w+)?$/)
    assert.equal(url.search, '')
    process.env.NODE_ENV = 'test'
    process.env.DATABASE_URL = url.href
    process.env.JWT_SECRET = 'segredo-ficticio-etapa-c-testes'
    const { PrismaClient } = await import(pathToFileURL(process.env.DESHI_ETAPA_C_TEST_CLIENT).href)
    const db = new PrismaClient({ datasourceUrl: url.href })
    globalThis.deshiPrisma = db
    const { programRoutes } = await import('../dist/modules/programs/program.routes.js')
    const { sessionRoutes } = await import('../dist/modules/sessions/sessions.routes.js')
    const app = Fastify()
    suite.after(async () => { await app.close(); await db.$disconnect() })
    await app.register(programRoutes)
    await app.register(sessionRoutes)
    const [owner, student, outsider] = await Promise.all(['PROFESSIONAL','STUDENT','STUDENT'].map(profile => {
        const id = randomUUID()
        return db.user.create({ data: { id, name: profile, email: id+'@test.local', passwordHash: 'ficticio', profile } })
    }))
    const call = (actor, method, path, payload) => app.inject({ method, url: path, payload,
        headers: { authorization: 'Bearer ' + jwt.sign({ userId: actor.id, jti: randomUUID() }, process.env.JWT_SECRET, { expiresIn: 360 }) } })
    async function request(status, actor, method, path, payload) {
        const res = await call(actor, method, path, payload)
        assert.equal(res.statusCode,status,res.body)
        return res.json()
    }
    const [modalities, activities, definitions] = await Promise.all([read('modalidades'), read('atividades'), read('campos-configuracao-atividades')])
    const map = new Map(activities.map(activity => [activity.id,activity]))
    const samples = new Map()
    for (const { atividadeId, campos } of definitions) {
        const activity = map.get(atividadeId)
        const key = activity.modalidadeId + campos.map(field=>field.chave).sort().join(',')
        if (!samples.has(key)) samples.set(key, { activity, campos })
    }
    assert.equal(samples.size, 9)
    for (const { id, nome } of modalities) {
        await db.modality.upsert({ where: { id }, create: { id, name: nome }, update: {} })
        await db.professionalModality.create({ data: { professionalId: owner.id, modalityId: id } })
    }
    await db.link.create({ data: { id: randomUUID(), professionalId: owner.id, studentId: student.id, status: 'ATIVO' } })

    for (const { activity, campos } of samples.values()) await suite.test(activity.nome, async () => {
        const data = { name: activity.nome, origin: 'PADRAO', modalityId: activity.modalidadeId, mediaUrl: activity.midiaUrl ?? null }
        await db.activity.upsert({ where: { id: activity.id }, create: { id: activity.id, ...data }, update: data })
        await db.activityFieldDefinition.upsert({ where: { activityId: activity.id }, create: { activityId: activity.id, fields: campos }, update: { fields: campos } })
        const valores = Object.fromEntries(campos.map(({ chave }) => [chave, goals[chave]]))
        const payload = { alunoId: student.id, nome: 'Programa ' + activity.nome, modalidadeId: activity.modalidadeId,
            atividades: [{ atividadeId: activity.id, ordem: 1, valores }] }
        const program = await request(201, owner, 'POST', '/programas', payload)
        const session = await request(201, student, 'POST', '/sessions', { programId: program.id })
        const base = '/sessions/' + session.id
        const endpoint = base + '/activities/' + activity.id
        const values = Object.fromEntries(Object.entries(valores).filter(([key]) => !['series','rounds','descansoSegundos'].includes(key)))

        await request(404, outsider, 'GET', base + '/state')
        await request(409, student, 'POST', endpoint + '/units', { number: 1, values })
        await request(200, student, 'POST', endpoint + '/start')
        await request(409, student, 'POST', endpoint + '/complete')
        await request(200, student, 'POST', endpoint + '/pause')
        await request(409, student, 'POST', endpoint + '/units', { number: 1, values })
        await request(200, student, 'POST', endpoint + '/resume')
        await request(400, student, 'POST', endpoint + '/units', { number: 1, values: { ...values, naoExiste: 1 } })
        if (Object.hasOwn(values, 'repeticoes')) {
            await request(400, student, 'POST', endpoint + '/units', { number: 1, values: {} })
        }
        const races = await Promise.all([1,2].map(()=>call(student, 'POST', endpoint + '/units', { number: 1, values })))
        assert.deepEqual(races.map(response=>response.statusCode).sort(),[200,409])
        const recorded = races.find(response=>response.statusCode===200).json().activities[0]
        const first = recorded.execution.series?.[0] ?? recorded.execution.unit
        assert.equal(first.status,'COMPLETED')
        assert.ok(first.startedAt)
        assert.ok(first.executedAt)
        const hasUnits = valores.series || valores.rounds
        if (hasUnits) {
            assert.equal(recorded.status,'RESTING')
            assert.equal(first.restMs,undefined)
            const revise = { number: 1, revision: first.executedAt, values: { ...values, ...(values.repeticoes && { repeticoes: 8 }) } }
            const edited = await request(200,student,'PATCH',endpoint+'/units',revise)
            assert.equal(edited.activities[0].execution.series[0].executedAt,first.executedAt)
            assert.equal(edited.activities[0].timeTracking.restStartedAt,recorded.timeTracking.restStartedAt)
            await request(409,student,'PATCH',endpoint+'/units',revise)
            await request(409,student,'POST',endpoint+'/units',{number:2,values})
            await request(200,student,'POST',base+'/pause')
            await request(200,student,'POST',base+'/resume')
            const resumed = await request(200,student,'POST',endpoint+'/rest/end')
            assert.equal(resumed.activities[0].timeTracking.restIntervals.length,2)
            assert.ok(resumed.activities[0].execution.series[0].restEndedAt)
            assert.ok(resumed.activities[0].execution.series[0].restMs >= 0)
            await request(409,student,'POST',endpoint+'/rest/end')
            await request(200,student,'POST',endpoint+'/units',{number:2,values})
        } else assert.equal(recorded.status,'COMPLETED')
        await request(409,student,'POST',endpoint+'/units',{number:hasUnits?2:1,values})
        await request(200,student,'POST',base+'/finish')
        const reading = await request(200,student,'GET',base+'/state')
        assert.equal(reading.programName,payload.nome)
        assert.equal(reading.modalityId,activity.modalidadeId)
        assert.equal(reading.status,'COMPLETED')
        assert.equal(reading.activities[0].fieldSnapshot.length,campos.length)
        assert.equal(reading.activities[0].execution.series?.length,hasUnits)
        assert.equal(reading.activities[0].timeTracking.restStartedAt,undefined)
        assert.deepEqual(reading.activities[0].prescribed,valores)
        assert.equal(Object.values(reading.timing.distribution).reduce((a,b)=>a+b),reading.timing.elapsedMs)
        await request(200,owner,'PUT','/programas/'+program.id,{...payload,nome:'Outro título'})
        const next = await request(201,student,'POST','/sessions',{programId:program.id})
        assert.equal(next.programName,'Outro título')
        assert.notEqual(next.id,session.id)
        assert.deepEqual(await request(200,student,'GET',base+'/state'),reading)
        const professionalSnapshot = await request(200,owner,'GET',base+'/result')
        assert.equal(professionalSnapshot.programName,payload.nome)
        assert.deepEqual(professionalSnapshot.timing,reading.timing)
        const history = await request(200,student,'GET','/sessions/history')
        assert.equal(history.find(item=>item.id===session.id).programName,payload.nome)
    })

    await suite.test('encerramento e interrupção preservam a atividade pendente', async () => {
        const gym = modalities.find(item=>item.nome==='Musculação').id
        const activityId = 'a7101d90-8d5c-4ad3-9d68-000000000001'
        const program = await request(201,owner,'POST','/programas',{
            alunoId:student.id, nome:'Treino parcial', modalidadeId:gym,
            atividades:[{atividadeId:activityId, ordem:1, valores:{series:2, repeticoes:5}}]
        })
        for (const [action,status] of [['finish','COMPLETED'], ['interrupt','INTERRUPTED']]) {
            const session=await request(201,student,'POST','/sessions',{programId:program.id})
            await request(200,student,'POST','/sessions/'+session.id+'/'+action)
            const saved=await request(200,student,'GET','/sessions/'+session.id+'/state')
            assert.equal(saved.status,status)
            assert.equal(saved.activities[0].status,'PENDING')
            assert.equal(saved.activities[0].execution,undefined)
            assert.equal(saved.timing.completedActivities,0)
        }
    })
})
