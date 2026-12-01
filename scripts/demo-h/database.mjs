import { isDeepStrictEqual as equal } from 'node:util'
import { Prisma } from '@prisma/client'
import { DemoError } from '../demo/catalog.mjs'
import { identifyDemoTarget } from '../demo/database.mjs'
import { validateActivityPrescription } from '../../dist/modules/configuracoes-atividades/validate-prescription.js'
import { definirCamposSchema } from '../../dist/modules/configuracoes-atividades/configuracoes-atividades.schema.js'
import { baseDate, originalItems } from './plan.mjs'

const groups = {
    programs: { table: 'Program', delegate: 'program', scalars: ['name', 'version'], child: 'programActivity', parent: 'programId' },
    templates: { table: 'WorkoutTemplate', delegate: 'workoutTemplate', scalars: ['name', 'description'], child: 'workoutTemplateActivity', parent: 'templateId' },
    profiles: { table: 'PrescriptionProfile', delegate: 'prescriptionProfile', scalars: ['name'] },
    media: { table: 'Activity', delegate: 'activity', scalars: ['mediaUrl'] }
}
const pairs = rows => new Map(rows.map(row => [row.id, row]))
const ids = rows => rows.map(row => row.id)
const select = names => Object.fromEntries(names.map(name => [name, true]))
const whereIds = ids => ({ id: { in: ids } })
const catalogUrl = (file, origin) => new URL('/media/catalogo/' + file, origin).href

function project(row, group) {
    return {
        ...Object.fromEntries(group.scalars.map(key => [key, row[key]])),
        ...(group.child && { items: originalItems(row.activities) })
    }
}

async function lock(tx, table, ids, mode) {
    if (ids.length) await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM ${Prisma.raw('"' + table + '"')}
        WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR ${Prisma.raw(mode)}
    `)
}

async function confirmIdentity(tx, plan, writing) {
    if (writing) {
        await lock(tx, 'User', ids(plan.baseline.users), 'SHARE')
        await lock(tx, 'Link', ids(plan.baseline.links), 'SHARE')
    }
    const users = pairs(await tx.user.findMany({ where: whereIds(ids(plan.baseline.users)), select: select(['id', 'email', 'profile']) }))
    const links = pairs(await tx.link.findMany({ where: whereIds(ids(plan.baseline.links)), select: select(['id', 'professionalId', 'studentId', 'status']) }))
    const selections = await tx.professionalModality.findMany({
        where: { professionalId: { in: ids(plan.baseline.users.filter(row => row.profile === 'PROFESSIONAL')) } }
    })
    for (const [rows, actual, attributes, label] of [
        [plan.baseline.users, users, ['email', 'profile'], 'conta'],
        [plan.baseline.links, links, ['professionalId', 'studentId', 'status'], 'vínculo']
    ]) {
        for (const row of rows) if (attributes.some(key => actual.get(row.id)?.[key] !== row[key])) {
            throw new DemoError('Identidade de ' + label + ' divergente no conjunto da Etapa F.')
        }
    }
    if (plan.baseline.selections.some(row => !selections.some(item => equal(row, item)))) {
        throw new DemoError('Existem modalidades da Etapa F não habilitadas.')
    }
}

async function getCatalog(tx, plan, entries) {
    const needed = new Set([...plan.byActivityId.keys(), ...ids(entries),
        ...idsFromItems(plan.baseline.programItems), ...idsFromItems(plan.baseline.templateItems),
        ...plan.baseline.sessions.flatMap(row => idsFromItems(row.activities))])
    const catalog = pairs(await tx.activity.findMany({
        where: whereIds([...needed]),
        include: { fieldDefinition: true }
    }))
    for (const id of needed) {
        const expected = plan.byActivityId.get(id) ?? plan.source.find(row => row.id === id)
        const row = catalog.get(id)
        if (!expected || !row || row.origin !== 'PADRAO' || row.professionalId !== null ||
            row.modalityId !== expected.modalityId || row.name !== expected.name) {
            throw new DemoError('Atividade padrão ou identidade ausente no destino: ' + id)
        }
        if (plan.byActivityId.has(id)) {
            const fields = definirCamposSchema.parse({ campos: row.fieldDefinition?.fields }).campos
            for (const [records, strict] of [[plan.programs, true], [plan.templates, false]]) {
                for (const entry of records.flatMap(item => item.after.items).filter(item => item.activityId === id)) {
                    validateActivityPrescription(id, { atividadeId: id, campos: fields }, entry.prescribed, strict)
                }
            }
            for (const entry of plan.official.flatMap(model => model.atividades).filter(item => item.atividadeId === id)) {
                validateActivityPrescription(id, { atividadeId: id, campos: fields }, entry.valores, entry.valores !== undefined)
            }
        }
    }
    return catalog
}

async function currentRecords(tx, plan, media, writing) {
    const current = {}
    for (const key of ['programs', 'templates', 'profiles']) {
        const group = groups[key]
        const expected = plan[key]
        if (writing) await lock(tx, group.table, ids(expected), 'UPDATE')
        const rows = pairs(await tx[group.delegate].findMany({
            where: whereIds(ids(expected)),
            select: {
                ...select(['id', 'professionalId', 'modalityId', ...group.scalars]),
                ...(key === 'programs' && { studentId: true }),
                ...(key === 'templates' && { archivedAt: true }),
                ...(group.child && { activities: { orderBy: { order: 'asc' }, select: select(['activityId', 'order', 'prescribed']) } })
            }
        }))
        current[key] = new Map(expected.map(entry => {
            const row = rows.get(entry.id)
            if (!row || row.professionalId !== entry.professionalId || row.modalityId !== entry.modalityId ||
                row.studentId !== entry.studentId || row.archivedAt) {
                throw new DemoError('Identidade, vínculo ou modalidade divergente em ' + group.table + ' ' + entry.id)
            }
            return [entry.id, project(row, group)]
        }))
    }
    if (writing) await lock(tx, 'Activity', ids(media), 'UPDATE')
    current.catalog = await getCatalog(tx, plan, media)
    current.media = new Map(media.map(entry => [entry.id, { mediaUrl: current.catalog.get(entry.id).mediaUrl }]))
    return current
}

function summarize(plan, current, media, assetOrigin, changes) {
    const countMedia = allIds => {
        const ids = new Set(allIds)
        const before = [...ids].filter(id => current.catalog.get(id)?.mediaUrl?.trim()).length
        const additions = changes.filter(change => change.group === 'media' && ids.has(change.id)).reduce(
            (net, change) => net + Number(Boolean(change.after.mediaUrl?.trim())) - Number(Boolean(change.before.mediaUrl?.trim())), 0)
        return { activities: ids.size, withUrl: before, projectedWithUrl: before + additions }
    }
    return {
        programs: plan.programs.map(row => ({ id: row.id, student: row.student, name: row.after.name,
            previousActivities: row.before.items.length, desiredActivities: row.after.items.length, version: row.after.version })),
        templates: plan.templates.map(row => ({ id: row.id, name: row.after.name,
            previousActivities: row.before.items.length, desiredActivities: row.after.items.length })),
        profileNames: plan.profiles.map(row => row.after.name),
        officialModels: plan.official.length,
        media: {
            scoped: countMedia([...current.catalog.keys()]),
            previousProgramActivities: countMedia(idsFromItems(plan.baseline.programItems)),
            programActivities: countMedia(plan.programs.flatMap(row => idsFromItems(row.after.items))),
            privateTemplates: countMedia(plan.templates.flatMap(row => idsFromItems(row.after.items))),
            historicalActivities: countMedia([...new Set(plan.baseline.sessions.flatMap(row => row.activities.map(item => item.activityId)))]),
            officialTemplates: countMedia(plan.official.flatMap(model => model.atividades.map(item => item.atividadeId))),
            associations: media.map(row => ({
                id: row.id, name: row.name,
                status: current.media.get(row.id).mediaUrl === catalogUrl(row.file, assetOrigin) ? 'associada' :
                    current.media.get(row.id).mediaUrl?.trim() ? 'preservada' : 'sem URL'
            })),
            withoutUrl: [...current.catalog.values()].filter(row => !row.mediaUrl?.trim() &&
                !changes.some(change => change.group === 'media' && row.id === change.id && change.after.mediaUrl?.trim()))
                .map(({ id, name }) => ({ id, name }))
        }
    }
}
const idsFromItems = items => items.map(row => row.activityId)

function compare(plan, current, media, assetOrigin) {
    const changes = []
    for (const key of ['programs', 'templates', 'profiles']) {
        for (const { id, before, after } of plan[key]) {
            const now = current[key].get(id)
            if (equal(now, after)) continue
            if (!equal(now, before)) throw new DemoError('Registro da Etapa F alterado fora do manifesto. Revise ' + id)
            changes.push({ group: key, id, before, after })
        }
    }
    return [...changes, ...mediaChanges(current, media, assetOrigin)]
}

function mediaChanges(current, media, assetOrigin) {
    return media.flatMap(({ id, file }) => {
        const before = current.media.get(id)
        return before.mediaUrl?.trim() ? [] : [{ group: 'media', id, before, after: { mediaUrl: catalogUrl(file, assetOrigin) } }]
    })
}

function reversal(journal, plan, current, media, assetOrigin) {
    const result = []
    const unique = new Set()
    for (const { group, id, before, after } of journal.changes) {
        const key = group + ':' + id
        if (unique.has(key)) throw new DemoError('Journal com registro duplicado.')
        unique.add(key)
        if (group === 'media') {
            const record = media.find(item => item.id === id)
            if (!record || (before.mediaUrl !== null && (typeof before.mediaUrl !== 'string' || before.mediaUrl.trim())) ||
                !equal(after, { mediaUrl: catalogUrl(record.file, assetOrigin) })) throw new DemoError('Journal de mídia inválido.')
        } else {
            const record = Object.hasOwn(groups, group) && plan[group].find(item => item.id === id)
            if (!record || !equal(before, record.before) || !equal(after, record.after)) throw new DemoError('Journal fora do manifesto.')
        }
        // A restauração dos itens cria uma versão nova. Uma sessão aberta após H pode referenciar a versão anterior.
        const restored = group === 'programs' ? { ...before, version: after.version + 1 } : before
        const now = current[group].get(id)
        if (equal(now, restored) || equal(now, before)) continue
        if (!equal(now, after)) throw new DemoError('Registro editado depois de H. Nenhuma reversão foi aplicada: ' + id)
        result.push({ group, id, before: now, after: restored })
    }
    return result
}

async function persist(tx, changes) {
    for (const [key, group] of Object.entries(groups)) {
        const rows = changes.filter(change => change.group === key)
        if (!rows.length) continue
        const scalars = [...group.scalars, ...(['templates', 'profiles'].includes(key) ? ['updatedAt'] : [])]
        const typed = name => name === 'version' ? 'integer' : name === 'updatedAt' ? 'timestamp' : 'text'
        const payload = rows.map(({ id, after }) => ({ id, ...Object.fromEntries(group.scalars.map(name => [name, after[name]])),
            updatedAt: new Date().toISOString() }))
        const count = await tx.$executeRaw(Prisma.sql`
            UPDATE ${Prisma.raw('"' + group.table + '"')} AS target
            SET ${Prisma.join(scalars.map(name => Prisma.raw('"' + name + '" = source."' + name + '"')))}
            FROM jsonb_to_recordset(${JSON.stringify(payload)}::jsonb) AS source(
                id text, ${Prisma.join(scalars.map(name => Prisma.raw('"' + name + '" ' + typed(name))))}
            )
            WHERE target.id = source.id
        `)
        if (count !== rows.length) throw new DemoError('O número de registros escritos diverge do plano.')
        if (group.child) {
            await tx[group.child].deleteMany({ where: { [group.parent]: { in: ids(rows) } } })
            await tx[group.child].createMany({ data: rows.flatMap(row => row.after.items.map(item => ({
                ...item, [group.parent]: row.id, prescribed: item.prescribed ?? Prisma.DbNull
            }))) })
        }
    }
}

export async function runExpansion(prisma, database, options, plan, media) {
    const writing = options.mode !== 'dry-run'
    return prisma.$transaction(async tx => {
        if (writing) await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(60201130)`
        else await tx.$executeRaw`SET TRANSACTION READ ONLY`
        const target = await identifyDemoTarget(tx, database)
        if (!target.templates || !target.profiles) throw new DemoError('O destino precisa das tabelas de modelos e perfis.')
        if (writing && options.confirmTarget !== target.confirmation) throw new DemoError('O destino diverge de --confirm-target.')
        await confirmIdentity(tx, plan, writing)
        const current = await currentRecords(tx, plan, media, writing)
        const changes = options.mode === 'rollback' ? reversal(options.journal, plan, current, media, options.assetOrigin)
            : compare(plan, current, media, options.assetOrigin)
        const report = summarize(plan, current, media, options.assetOrigin, changes)
        if (writing && options.mode === 'apply') await options.saveJournal(changes)
        if (writing) await persist(tx, changes)
        return { baseDate, destination: target.confirmation, mode: options.mode, ...report,
            pendingOrWritten: Object.fromEntries(Object.keys(groups).map(key => [key, changes.filter(item => item.group === key).length])) }
    }, { isolationLevel: writing ? 'Serializable' : 'RepeatableRead', timeout: 45000 })
}


// O complemento só lê a identidade do catálogo e escreve URLs vazias dos IDs revisados.
export async function runMediaOnly(prisma, database, options, media) {
    if (!media.length || new Set(ids(media)).size !== media.length) throw new DemoError('O manifesto do complemento está vazio ou tem IDs duplicados.')
    const writing = options.mode !== 'dry-run'
    return prisma.$transaction(async tx => {
        if (writing) await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(60201130)`
        else await tx.$executeRaw`SET TRANSACTION READ ONLY`
        const target = await identifyDemoTarget(tx, database)
        if (writing && options.confirmTarget !== target.confirmation) throw new DemoError('O destino diverge de --confirm-target.')
        if (writing) await lock(tx, 'Activity', ids(media), 'UPDATE')
        const catalog = pairs(await tx.activity.findMany({
            where: whereIds(ids(media)), select: select(['id', 'name', 'modalityId', 'origin', 'professionalId', 'mediaUrl'])
        }))
        const current = { media: new Map(media.map(entry => {
            const row = catalog.get(entry.id)
            if (row?.name !== entry.name || row.modalityId !== entry.modalityId ||
                row.origin !== 'PADRAO' || row.professionalId !== null) {
                throw new DemoError('Atividade padrão divergente no destino: ' + entry.id)
            }
            return [entry.id, { mediaUrl: row.mediaUrl }]
        })) }
        if (options.journal?.changes.some(row => row.group !== 'media')) throw new DemoError('O journal precisa conter apenas mídias.')
        const changes = options.mode === 'rollback'
            ? reversal(options.journal, {}, current, media, options.assetOrigin)
            : mediaChanges(current, media, options.assetOrigin)
        if (options.mode === 'apply') await options.saveJournal(changes)
        if (writing) await persist(tx, changes)
        return {
            destination: target.confirmation, mode: options.mode, scope: 'h-complemento',
            pendingOrWritten: changes.length,
            activities: media.map(entry => ({ id: entry.id, name: entry.name,
                status: changes.some(change => change.id === entry.id) ? 'mudança planejada' : 'inalterada' }))
        }
    }, { isolationLevel: writing ? 'Serializable' : 'RepeatableRead', timeout: 45000 })
}
