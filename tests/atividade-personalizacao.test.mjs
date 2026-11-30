import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Fastify from 'fastify'
import jwt from 'jsonwebtoken'

process.env.NODE_ENV = 'test'
process.env.JWT_SECRET = 'fixture-isolada-personalizacao'
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:1/isolated'

test('personalização de atividades nas rotas HTTP reais com persistência simulada', async (suite) => {
    const read = (name) => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)))
    const catalogo = read('atividades')
    const definicoes = read('campos-configuracao-atividades')
    const modalidades = read('modalidades')
    const supino = catalogo.find((a) => a.nome === 'Supino reto')
    const esteira = catalogo.find((a) => a.nome === 'Esteira Ergométrica')
    const postura = catalogo.find((a) => a.nome === 'Postura da árvore')
    const [pro, outro, aluno] = ['PROFESSIONAL', 'PROFESSIONAL', 'STUDENT'].map((profile) => ({ id: randomUUID(), profile }))
    const users = [pro, outro, aluno]
    const activities = new Map([supino, esteira, postura].map((a) => [a.id, {
        id: a.id, name: a.nome, description: a.descricao ?? null, mediaUrl: a.midiaUrl ?? null,
        muscleGroup: a.grupoMuscular ?? null, modalityId: a.modalidadeId, origin: 'PADRAO', professionalId: null,
    }]))
    const fields = new Map(definicoes.filter((d) => activities.has(d.atividadeId)).map((d) => [d.atividadeId, structuredClone(d.campos)]))
    const date = new Date('2025-01-01')
    const defaults = [
        { activityId: supino.id, professionalId: pro.id, values: { series: 3, repeticoes: 8, cargaKg: 11 } },
        { activityId: supino.id, professionalId: outro.id, values: { series: 4, repeticoes: 99 } },
        { activityId: postura.id, professionalId: outro.id, values: { duracaoSegundos: 19 } },
    ].map((row) => ({ ...row, id: randomUUID(), createdAt: date, updatedAt: date }))
    const used = new Set()
    let simulateFieldFailure = false
    globalThis.deshiPrisma = {
        user: { findUnique: ({ where }) => users.find((u) => u.id === where.id) },
        revokedToken: { findFirst: () => null },
        modality: { findMany: () => modalidades.map((m) => ({ id: m.id, name: m.nome })) },
        professionalModality: { findMany: ({ where }) => (where.professionalId === pro.id ? [supino.modalidadeId, postura.modalidadeId] : [supino.modalidadeId]).map((modalityId) => ({ modalityId })) },
        activityFieldDefinition: { findUnique: ({ where }) => fields.has(where.activityId) ? { fields: structuredClone(fields.get(where.activityId)) } : null },
        activityConfiguration: { findMany: ({ where }) => defaults.filter((c) => c.activityId === where.activityId && c.professionalId === where.professionalId) },
        programActivity: { findFirst: ({ where }) => used.has(where.activityId) ? where : null },
        sessionActivity: { findFirst: () => null },
        workoutTemplateActivity: { findFirst: () => null },
        activity: {
            findUnique: ({ where }) => activities.get(where.id),
            findMany: () => [...activities.values()],
            async create({ data }) {
                if (activities.has(data.id)) throw Object.assign(new Error('duplicate fixture'), { code: 'P2002' })
                const { fieldDefinition, configurations, ...row } = data
                // Simula o contrato de escrita aninhada. As três tabelas só recebem valores após todas as etapas.
                if (fieldDefinition && simulateFieldFailure) throw new Error('falha simulada na definição')
                const definition = fieldDefinition && structuredClone(fieldDefinition.create.fields)
                const habit = configurations?.create && { ...structuredClone(configurations.create), activityId: row.id }
                activities.set(row.id, row)
                if (definition) fields.set(row.id, definition)
                if (habit) defaults.push(habit)
                return row
            },
            async updateMany({ where, data }) {
                const row = activities.get(where.id)
                if (!row || row.origin !== where.origin || row.professionalId !== where.professionalId) return { count: 0 }
                Object.assign(row, data)
                return { count: 1 }
            },
        },
    }

    const [{ atividadeRoutes }, { configuracaoAtividadeRoutes }] = await Promise.all([
        import('../dist/modules/atividades/atividades.routes.js'),
        import('../dist/modules/configuracoes-atividades/configuracoes-atividades.routes.js'),
    ])
    const app = Fastify()
    suite.after(() => app.close())
    app.register(atividadeRoutes)
    app.register(configuracaoAtividadeRoutes)

    async function http(user, method, url, status, payload) {
        const token = user && jwt.sign({ userId: user.id }, process.env.JWT_SECRET, { jwtid: randomUUID(), expiresIn: '1h' })
        const response = await app.inject({
            method, url, payload, headers: token ? { authorization: 'Bearer ' + token } : {},
        })
        assert.equal(response.statusCode, status, response.body)
        return response.headers['content-type']?.includes('application/json') ? response.json() : response.body
    }
    const copy = (user, activity, status, body = {}) => http(user, 'POST', '/atividades/' + activity + '/personalizar', status,
        { nome: 'Versão de teste', operacaoId: randomUUID(), ...body })
    const getFields = (user, activity, status, optIn = true) =>
        http(user, 'GET', '/atividades/' + activity + '/campos-configuracao' + (optIn ? '?incluirPadrao=1' : ''), status)
    const edit = (user, activity, status, data) => http(user, 'PUT', '/atividades/' + activity, status, data)

    await suite.test('mídia do catálogo e campos são copiados, sem mutar o original', async () => {
        const { atividade } = await copy(pro, esteira.id, 201, { nome: 'Esteira guiada', descricao: 'Instruções revistas' })
        assert.notEqual(atividade.id, esteira.id)
        assert.equal(atividade.origem, 'PERSONALIZADA')
        assert.equal(atividade.profissionalId, pro.id)
        assert.equal(atividade.modalidadeId, esteira.modalidadeId)
        assert.equal(atividade.midiaUrl, esteira.midiaUrl)
        assert.deepEqual(fields.get(atividade.id), fields.get(esteira.id))
        await edit(pro, atividade.id, 200, { nome: 'Esteira atualizada', modalidadeId: esteira.modalidadeId })
        assert.equal(activities.get(esteira.id).mediaUrl, esteira.midiaUrl)
        assert.equal(activities.get(esteira.id).name, esteira.nome)
    })

    await suite.test('cópia de Yoga sem mídia e nova cópia própria com definição ajustada', async () => {
        const { atividade } = await copy(pro, postura.id, 201, { reaproveitarMetas: true })
        assert.equal(atividade.midiaUrl, undefined)
        assert.equal((await getFields(pro, atividade.id, 200)).configuracaoPadrao, null)
        const campos = fields.get(atividade.id).map((campo) => ({ ...campo, obrigatorio: false }))
        const propria = (await copy(pro, atividade.id, 201, { campos })).atividade
        assert.equal(fields.get(propria.id)[0].obrigatorio, false)
        assert.equal(fields.get(atividade.id)[0].obrigatorio, true)
        assert.equal(fields.get(postura.id)[0].obrigatorio, true)
        await copy(outro, atividade.id, 404)
    })

    await suite.test('metas pertencem ao chamador e são copiadas somente mediante opção', async () => {
        const comMetas = (await copy(pro, supino.id, 201, { reaproveitarMetas: true })).atividade
        const semMetas = (await copy(pro, supino.id, 201)).atividade
        assert.deepEqual((await getFields(pro, comMetas.id, 200)).configuracaoPadrao.valores, { series: 3, repeticoes: 8, cargaKg: 11 })
        assert.equal((await getFields(pro, semMetas.id, 200)).configuracaoPadrao, null)
        await getFields(outro, comMetas.id, 404)
        assert.equal(Object.hasOwn(await getFields(pro, supino.id, 200, false), 'configuracaoPadrao'), false)
    })

    await suite.test('omite valores incompatíveis e exige metas válidas quando faltam campos obrigatórios', async () => {
        const campos = fields.get(supino.id).filter((campo) => campo.chave !== 'cargaKg')
        const completa = await copy(pro, supino.id, 201, { campos, reaproveitarMetas: true })
        assert.deepEqual(completa.metasHabituais.omitidas, ['cargaKg'])
        assert.deepEqual((await getFields(pro, completa.atividade.id, 200)).configuracaoPadrao.valores, { series: 3, repeticoes: 8 })
        const descanso = campos.map((campo) => campo.chave === 'descansoSegundos' ? { ...campo, obrigatorio: true } : campo)
        const incompleta = await copy(pro, supino.id, 201, { campos: descanso, reaproveitarMetas: true })
        assert.equal(incompleta.metasHabituais.estado, 'incompativeis')
        assert.deepEqual(incompleta.metasHabituais.pendentes, ['descansoSegundos'])
        assert.equal((await getFields(pro, incompleta.atividade.id, 200)).configuracaoPadrao, null)
    })

    await suite.test('mídia pode ser removida ou substituída por outra referência HTTP(S)', async () => {
        const semMidia = (await copy(pro, esteira.id, 201, { midiaUrl: null })).atividade
        assert.equal(semMidia.midiaUrl, undefined)
        const troca = (await copy(pro, supino.id, 201, { midiaUrl: esteira.midiaUrl })).atividade
        assert.equal(troca.midiaUrl, esteira.midiaUrl)
        await copy(pro, esteira.id, 400, { midiaUrl: 'file:///arquivo.mp4' })
    })

    await suite.test('permissões, modalidade habilitada e compatibilidade da edição anterior', async () => {
        await copy(null, supino.id, 401)
        await copy(aluno, supino.id, 403)
        await copy(outro, postura.id, 403)
        await copy(pro, supino.id, 400, { profissionalId: outro.id })
        await copy(pro, supino.id, 400, { modalidadeId: postura.modalidadeId })
        await edit(pro, supino.id, 404, { nome: 'Outro', modalidadeId: supino.modalidadeId })
        const propria = await http(pro, 'POST', '/atividades', 201, { nome: 'Cadastro do zero', modalidadeId: supino.modalidadeId })
        await edit(outro, propria.id, 404, { nome: 'Outro', modalidadeId: supino.modalidadeId })
        used.add(propria.id)
        await edit(pro, propria.id, 409, { nome: 'Outro', modalidadeId: postura.modalidadeId })
        await edit(pro, propria.id, 200, { nome: 'Atualizada', modalidadeId: supino.modalidadeId })
        assert.ok(!(await http(outro, 'GET', '/atividades', 200)).some((a) => a.id === propria.id))
    })

    await suite.test('falha de campos reverte tudo e a repetição concorrente produz uma cópia', async () => {
        const body = { operacaoId: randomUUID(), reaproveitarMetas: true }
        const counts = () => [activities.size, fields.size, defaults.length]
        const before = counts()
        simulateFieldFailure = true
        await copy(pro, supino.id, 500, body)
        assert.deepEqual(counts(), before)
        simulateFieldFailure = false
        const token = jwt.sign({ userId: pro.id }, process.env.JWT_SECRET, { jwtid: randomUUID(), expiresIn: '1h' })
        const options = { url: '/atividades/' + supino.id + '/personalizar', method: 'POST',
            payload: { ...body, nome: 'Uma única versão' }, headers: { authorization: 'Bearer ' + token } }
        const responses = await Promise.all([app.inject(options), app.inject(options)])
        assert.deepEqual(responses.map((r) => r.statusCode).sort(), [200, 201])
        assert.equal(responses[0].json().atividade.id, responses[1].json().atividade.id)
        assert.deepEqual(counts(), before.map((count) => count + 1))
    })
})

test('histórico mantém os snapshots e só consulta o catálogo para registros legados', async () => {
    const { SessionsService } = await import('../dist/modules/sessions/sessions.service.js')
    const snapshot = {
        activityId: 'a', order: 1, status: 'COMPLETED', nome: 'Nome original',
        prescribed: { series: 3, repeticoes: 8 }, execution: { values: { repeticoes: 7 } },
    }
    const legacy = { activityId: 'a', order: 2, status: 'COMPLETED' }
    const session = { id: 's', studentId: 'a', professionalId: 'p', startedAt: new Date(), activities: [snapshot, legacy] }
    const service = new SessionsService({}, {
        findById: async () => session,
        findByStudentId: async () => [session],
    }, {}, {
        listar: async () => [{ id: 'a', nome: 'Nome atual', midiaUrl: 'https://fixture.test/demo.mp4', grupoMuscular: 'Grupo atual' }],
    })
    const [result, [studentHistory], [professionalHistory]] = await Promise.all([
        service.getSessionResult('s', 'p'), service.getStudentSessions('a'), service.getProfessionalStudentSessions('a', 'p'),
    ])
    for (const row of [result, studentHistory, professionalHistory]) {
        const { timing, ...preserved } = row.activities[0]
        assert.deepEqual(preserved, snapshot)
        assert.equal(timing.coverage, 'unavailable')
        assert.equal(row.activities[1].metadataSource, 'catalog')
        assert.equal(row.activities[1].nome, 'Nome atual')
        assert.equal(row.activities[1].midiaUrl, 'https://fixture.test/demo.mp4')
    }
})
