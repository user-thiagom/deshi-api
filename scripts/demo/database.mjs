import { readFile, stat } from 'node:fs/promises'
import { Prisma } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { sessionCreateData } from '../../dist/shared/database/repositories.js'
import { DemoError, prepareCatalog, insertCatalog } from './catalog.mjs'
import { createPlan } from './plan.mjs'

const managedModels = [
    ['users', 'user', ['email', 'profile']],
    ['links', 'link', ['professionalId', 'studentId']],
    ['programs', 'program', ['professionalId', 'studentId', 'modalityId']],
    ['sessions', 'workoutSession', ['professionalId', 'studentId', 'programId', 'programVersion']],
    ['weights', 'studentWeightRecord', ['studentId']],
    ['templates', 'workoutTemplate', ['professionalId', 'modalityId']],
    ['profiles', 'prescriptionProfile', ['professionalId', 'modalityId']]
]
const byId = rows => new Map(rows.map(row => [row.id, row]))
const pair = (a,b) => a + ':' + b

async function target(tx, url) {
    const [db] = await tx.$queryRaw`
        SELECT current_database()::text AS database, current_schema()::text AS schema,
               current_setting('neon.timeline_id', true) AS timeline
    `
    const requestedSchema = url.searchParams.get('schema') ?? 'public'
    if (db.schema !== requestedSchema || db.database !== decodeURIComponent(url.pathname.slice(1))) {
        throw new DemoError('O database ou schema efetivo diverge da conexão configurada.')
    }
    const [tables] = await tx.$queryRaw`
        SELECT to_regclass(format('%I.%I', ${db.schema}::text, 'WorkoutTemplate')) IS NOT NULL AS template,
               to_regclass(format('%I.%I', ${db.schema}::text, 'WorkoutTemplateActivity')) IS NOT NULL AS items,
               to_regclass(format('%I.%I', ${db.schema}::text, 'PrescriptionProfile')) IS NOT NULL AS profiles
    `
    return { ...db, host: url.host, confirmation: url.host + '/' + db.database + '#' + db.schema + (db.timeline ? '@' + db.timeline : ''),
        tables, templates: tables.template && tables.items, profiles: tables.profiles }
}

async function checkTarget(options, dest, url) {
    if (options.confirmTarget !== dest.confirmation) throw new DemoError(
        'Confirme o destino com --confirm-target ' + dest.confirmation + ', após revisar o dry-run.')
    if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return
    if (!options.backup) throw new DemoError('Informe o caminho do backup privado deste destino em --backup.')
    const backup = await stat(options.backup).catch(() => null)
    if (!backup?.isFile() || backup.size === 0 || (backup.mode & 0o077) !== 0) {
        throw new DemoError('O backup deve existir, conter dados e estar protegido contra leitura de terceiros.')
    }
}

async function inventory(tx, plan) {
    const missing = {}
    for (const [key, delegate, immutable] of managedModels) {
        const expected = byId(plan[key])
        const ids = [...expected.keys()]
        const where = key === 'users'
            ? { OR: [{ id: { in: ids } }, { email: { in: plan.users.map(row => row.email), mode: 'insensitive' } }] }
            : { id: { in: ids } }
        const found = ids.length ? await tx[delegate].findMany({ where,
            select: { id: true, ...Object.fromEntries(immutable.map(field => [field, true])) } }) : []
        for (const row of found) {
            const original = expected.get(row.id)
            if (!original || immutable.some(field => row[field] !== original[field])) {
                throw new DemoError(key === 'users'
                    ? 'Um e-mail de demonstração já está ocupado ou a identidade não confere.'
                    : 'Identidade divergente em um registro de demonstração de ' + key + '.')
            }
            expected.delete(row.id)
        }
        missing[key] = [...expected.values()]
    }
    const links = new Map(plan.links.map(row => [pair(row.professionalId, row.studentId), row.id]))
    const foundLinks = await tx.link.findMany({ where: {
        professionalId: { in: plan.users.filter(row => row.profile === 'PROFESSIONAL').map(row => row.id) },
        studentId: { in: plan.users.filter(row => row.profile === 'STUDENT').map(row => row.id) }
    }, select: { id: true, professionalId: true, studentId: true } })
    if (foundLinks.some(row => links.has(pair(row.professionalId, row.studentId)) &&
        links.get(pair(row.professionalId, row.studentId)) !== row.id)) throw new DemoError('Vínculo já ocupado por outro registro.')
    const selections = await tx.professionalModality.findMany({
        where: { professionalId: { in: plan.selections.map(row => row.professionalId) } }
    })
    const existingSelections = new Set(selections.map(row => pair(row.professionalId, row.modalityId)))
    missing.selections = plan.selections.filter(row => !existingSelections.has(pair(row.professionalId, row.modalityId)))
    return missing
}

async function insertDemo(tx, plan, missing, password) {
    const put = (delegate, data) => data.length ? tx[delegate].createMany({ data }) : undefined
    if (missing.users.length) {
        if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) {
            throw new DemoError('Informe DEMO_PASSWORD com pelo menos 8 caracteres e no máximo 72 bytes.')
        }
        const users = await Promise.all(missing.users.map(async row => ({ ...row, passwordHash: await bcrypt.hash(password, 10) })))
        await put('user', users)
    }
    const itemsOf = (items, parent, ids) => {
        const keys = new Set(ids.map(row => row.id))
        return items.filter(row => keys.has(row[parent]))
    }
    await put('professionalModality', missing.selections)
    await put('link', missing.links)
    await put('program', missing.programs)
    await put('programActivity', itemsOf(plan.programItems, 'programId', missing.programs))
    const sessions = missing.sessions.map(sessionCreateData)
    await put('workoutSession', sessions.map(({ activities, ...row }) => row))
    await put('sessionActivity', sessions.flatMap(({ id, activities }) => activities.create.map(row => ({ sessionId: id, ...row }))))
    await put('studentWeightRecord', missing.weights)
    await put('workoutTemplate', missing.templates)
    await put('workoutTemplateActivity', itemsOf(plan.templateItems, 'templateId', missing.templates))
    await put('prescriptionProfile', missing.profiles)
}

function idsOf(rows) { return new Set(rows.map(row => row.id)) }
function eitherUser(ids) { return { OR: [{ professionalId: { in: ids } }, { studentId: { in: ids } }] } }
function assertOwned(rows, expected, group) {
    if (rows.some(row => !expected.has(row.id))) throw new DemoError('Remoção cancelada por dados não gerenciados em ' + group + '.')
}

async function removeDemo(tx, plan, dest) {
    if (dest.tables.template !== dest.tables.items) throw new DemoError('Estruturas de modelos incompletas. Remoção cancelada.')
    const accounts = [...idsOf(plan.users)]
    // Bloqueia as chaves pai antes de conferir dependências que poderiam sofrer cascata ou SET NULL.
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "User" WHERE "id" IN (${Prisma.join(accounts)}) FOR UPDATE`)
    const programs = byId(plan.programs)
    await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Program" WHERE "id" IN (${Prisma.join([...programs.keys()])}) FOR UPDATE`)
    const related = eitherUser(accounts)
    const [links, programRows, sessions, invites, custom, configs, weights, selections, templateRows, profiles] = await Promise.all([
        tx.link.findMany({ where: related, select: { id: true } }),
        tx.program.findMany({ where: related, select: { id: true } }),
        tx.workoutSession.findMany({ where: { OR: [...related.OR, { programId: { in: [...programs.keys()] } }] },
            select: { id: true, studentId: true, professionalId: true, programId: true } }),
        tx.invite.count({ where: related }),
        tx.activity.count({ where: { professionalId: { in: accounts } } }),
        tx.activityConfiguration.count({ where: { professionalId: { in: accounts } } }),
        tx.studentWeightRecord.findMany({ where: { studentId: { in: accounts } }, select: { id: true } }),
        tx.professionalModality.findMany({ where: { professionalId: { in: accounts } } }),
        dest.templates ? tx.workoutTemplate.findMany({ where: { professionalId: { in: accounts } }, select: { id: true } }) : [],
        dest.profiles ? tx.prescriptionProfile.findMany({ where: { professionalId: { in: accounts } }, select: { id: true } }) : []
    ])
    if (invites || custom || configs) throw new DemoError('Remoção cancelada por convites, atividades privadas ou metas não gerenciados.')
    assertOwned(links, idsOf(plan.links), 'vínculos')
    assertOwned(programRows, idsOf(plan.programs), 'programas')
    assertOwned(weights, idsOf(plan.weights), 'pesagens')
    assertOwned(templateRows, idsOf(plan.templates), 'modelos')
    assertOwned(profiles, idsOf(plan.profiles), 'perfis')
    const expectedSelections = new Set(plan.selections.map(row => pair(row.professionalId, row.modalityId)))
    if (selections.some(row => !expectedSelections.has(pair(row.professionalId, row.modalityId)))) {
        throw new DemoError('Remoção cancelada por modalidades de demonstração alteradas.')
    }
    for (const session of sessions) {
        const program = programs.get(session.programId)
        // Inclui sessões executadas ao vivo somente quando programa, aluno e profissional são da mesma demonstração.
        if (!program || program.studentId !== session.studentId || program.professionalId !== session.professionalId) {
            throw new DemoError('Remoção cancelada por sessão com relacionamento externo.')
        }
    }
    const sessionsDeleted = await tx.workoutSession.deleteMany({ where: { id: { in: sessions.map(row => row.id) } } })
    const programsDeleted = await tx.program.deleteMany({ where: { id: { in: programRows.map(row => row.id) } } })
    const usersDeleted = await tx.user.deleteMany({ where: { id: { in: accounts } } })
    return { sessions: sessionsDeleted.count, programs: programsDeleted.count, users: usersDeleted.count }
}

async function withFixtureCatalog(files) {
    const fields = JSON.parse(await readFile(
        new URL('../../data/campos-configuracao-atividades.json', import.meta.url), 'utf8'))
    const byActivity = new Map(fields.map(definition => [definition.atividadeId, definition.campos]))
    return { modalities: files.modalities.map(row => ({ id: row.id, name: row.nome })),
        catalog: [...files.base, ...files.additions].filter(row => row.campos ?? byActivity.has(row.id)).map(row => ({
            id: row.id, name: row.nome, modalityId: row.modalidadeId, origin: row.origem ?? 'PADRAO',
            fieldDefinition: { fields: row.campos ?? byActivity.get(row.id) }, mediaUrl: row.midiaUrl, muscleGroup: row.grupoMuscular
        })) }
}

export async function runDemo(prisma, files, url, options) {
    return prisma.$transaction(async tx => {
        if (options.action === 'dry-run') await tx.$executeRaw`SET TRANSACTION READ ONLY`
        else await tx.$executeRaw`SELECT pg_advisory_xact_lock(60201130)`
        const destination = await target(tx, url)
        if (options.action !== 'dry-run') await checkTarget(options, destination, url)
        const fixtures = options.action === 'remove' ? await withFixtureCatalog(files) : await prepareCatalog(tx, files)
        const result = { destination, action: options.action, catalogAdditionsPending: fixtures.missing?.length }
        if (options.scope === 'catalog') {
            if (options.action === 'apply') result.created = await insertCatalog(tx, fixtures.missing)
            result.officialModelsValidated = files.official.length
            return result
        }
        const plan = createPlan(options.baseDate, fixtures.modalities, fixtures.catalog, files.official)
        const skipped = []
        for (const [supported, groups] of [
            [destination.templates, ['templates', 'templateItems']], [destination.profiles, ['profiles']]
        ]) {
            if (supported && !options.coreOnly) continue
            for (const group of groups) {
                skipped.push({ group, count: plan[group].length })
                plan[group] = []
            }
        }
        const missing = await inventory(tx, plan)
        if (options.action === 'remove') return { ...result, removed: await removeDemo(tx, plan, destination) }
        if (options.action === 'apply') {
            if (fixtures.missing.length) throw new DemoError('Aplique o catálogo incremental antes de popular as contas de demonstração.')
            await insertDemo(tx, plan, missing, process.env.DEMO_PASSWORD)
        }
        const newPrograms = idsOf(missing.programs)
        const newTemplates = idsOf(missing.templates)
        const totals = Object.fromEntries(Object.entries(missing).map(([key, rows]) => [key, rows.length]))
        totals.programItems = plan.programItems.filter(row => newPrograms.has(row.programId)).length
        totals.templateItems = plan.templateItems.filter(row => newTemplates.has(row.templateId)).length
        totals.sessionActivities = missing.sessions.reduce((sum, row) => sum + row.activities.length, 0)
        return { ...result, baseDate: options.baseDate.toISOString().slice(0, 10), skipped,
            planned: Object.fromEntries(Object.entries(plan).filter(([, rows]) => Array.isArray(rows)).map(([key, rows]) => [key, rows.length])),
            sessionActivities: plan.sessions.reduce((sum, row) => sum + row.activities.length, 0),
            [options.action === 'apply' ? 'created' : 'pending']: totals,
            scenarios: plan.scenarios }
    }, { timeout: 45000 })
}

export { target as identifyDemoTarget }
