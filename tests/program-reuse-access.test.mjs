import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import Fastify from 'fastify'
import jwt from 'jsonwebtoken'

process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:1/isolated'
process.env.JWT_SECRET = 'fixture-isolada-reuso-programa'

test('contrato de visibilidade e criação de programas em Fastify isolado', async (suite) => {
    const [pro, other, student] = ['PROFESSIONAL','PROFESSIONAL','STUDENT'].map((profile) => ({ id: randomUUID(), profile }))
    const users = [pro, other, student]
    const gym = randomUUID()
    const yoga = randomUUID()
    const publicId = randomUUID()
    const privateId = randomUUID()
    const ownWrongModality = randomUUID()
    const old = { id: randomUUID(), name: 'Original', professionalId: pro.id, studentId: student.id, modalityId: gym,
        createdAt: new Date(), version: 3, activities: [{ activityId: publicId, order: 1 }] }
    const foreign = { ...old, id: randomUUID(), professionalId: other.id }
    const data = new Map([[old.id, old], [foreign.id, foreign]])
    const catalog = new Map([
        [publicId, { modalidadeId: gym, origem: 'PADRAO' }],
        [privateId, { modalidadeId: yoga, origem: 'PERSONALIZADA', profissionalId: other.id }],
        [ownWrongModality, { modalidadeId: yoga, origem: 'PERSONALIZADA', profissionalId: pro.id }],
    ])
    let active = true
    globalThis.deshiPrisma = {
        user: { findUnique: ({ where }) => users.find((u) => u.id === where.id) ?? null },
        revokedToken: { findFirst: () => null },
    }
    const [{ programRoutes }, { ProgramService }] = await Promise.all([
        import('../dist/modules/programs/program.routes.js'), import('../dist/modules/programs/program.service.js'),
    ])
    const service = new ProgramService({
        findById: async (id) => data.get(id) ?? null,
        findByProfessionalId: async (id) => [...data.values()].filter((program) => program.professionalId === id),
        create: async (body) => {
            const program = { ...body, id: randomUUID(), version: 1, createdAt: new Date() }
            data.set(program.id, program)
            return program
        },
    }, {
        findActivity: async (id) => catalog.get(id) ?? null,
        findActivityFields: async (id) => ({ atividadeId: id, campos: [{ chave: 'descansoSegundos', tipo: 'duracao', unidade: 's', min: 0, obrigatorio: false }] }),
        hasProfessionalModality: async () => true,
        isStudentLinkedToProfessional: async (owner, target) => active && owner === pro.id && target === student.id,
    }, { findById: async (id) => users.find((u) => u.id === id) })
    const app = Fastify()
    suite.after(() => app.close())
    app.register(programRoutes, { programService: service })
    const payload = (id = publicId) => ({ alunoId: student.id, modalidadeId: gym, nome: 'Cópia', atividades: [{ atividadeId: id, ordem: 1, valores: {} }] })
    async function request(user, method, url, status, body) {
        const token = user && jwt.sign({ userId: user.id }, process.env.JWT_SECRET, { jwtid: randomUUID(), expiresIn: '1h' })
        const result = await app.inject({ method, url, payload: body, headers: token ? { authorization: 'Bearer ' + token } : {} })
        assert.equal(result.statusCode, status, result.body)
        return result.json()
    }

    await suite.test('GET e PUT retornam 404 iguais para programa alheio ou ausente', async () => {
        const missing = '/programas/' + randomUUID()
        const otherPath = '/programas/' + foreign.id
        for (const method of ['GET','PUT']) {
            const body = method === 'PUT' ? payload() : undefined
            assert.deepEqual(await request(pro, method, otherPath, 404, body), await request(pro, method, missing, 404, body))
        }
    })

    await suite.test('visibilidade da atividade precede validação de modalidade', async () => {
        await request(pro, 'POST', '/programas', 404, payload(randomUUID()))
        await request(pro, 'POST', '/programas', 404, payload(privateId))
        await request(pro, 'POST', '/programas', 400, payload(ownWrongModality))
    })

    await suite.test('vínculo encerrado preserva leitura do proprietário e impede criação', async () => {
        active = false
        await request(pro, 'GET', '/programas/' + old.id, 200)
        await request(pro, 'POST', '/programas', 403, payload())
        active = true
    })

    await suite.test('autenticação, perfil e prescrição explicitamente vazia no novo programa', async () => {
        await request(null, 'POST', '/programas', 401, payload())
        await request(student, 'POST', '/programas', 403, payload())
        const program = await request(pro, 'POST', '/programas', 201, payload())
        assert.notEqual(program.id, old.id)
        assert.equal(program.version, 1)
        assert.equal(program.alunoId, student.id)
        assert.deepEqual(program.atividades[0].valores, {})
        assert.equal(Object.hasOwn((await request(pro, 'GET', '/programas/' + old.id, 200)).atividades[0], 'valores'), false)
        const list = await request(pro, 'GET', '/programas', 200)
        assert.ok(!list.some((program) => program.id === foreign.id))
    })
})

test('sessão da cópia com prescrição vazia explícita não recebe a resolução legada', async () => {
    const { SessionsService } = await import('../dist/modules/sessions/sessions.service.js')
    const activityId = randomUUID()
    const studentId = randomUUID()
    const professionalId = randomUUID()
    const program = { id: randomUUID(), studentId, professionalId, version: 1, activities: [{ activityId, order: 1 }] }
    const copy = { ...program, id: randomUUID(), activities: [{ activityId, order: 1, prescribed: {} }] }
    const habitual = { atividadeId: activityId, profissionalId: professionalId, atualizadoEm: '2025-01-01', valores: { descansoSegundos: 20 } }
    let lookups = 0
    const service = new SessionsService({ findById: async (id) => id === copy.id ? copy : program },
        { create: async (session) => session }, { listar: async () => { lookups++; return [habitual] } })
    const explicit = await service.startSession(copy.id, studentId)
    assert.deepEqual(explicit.activities[0].prescribed, {})
    assert.equal(lookups, 0)
    const inherited = await service.startSession(program.id, studentId)
    assert.deepEqual(inherited.activities[0].prescribed, habitual.valores)
    assert.equal(lookups, 1)
})
