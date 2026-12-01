import 'dotenv/config'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, readFile, stat, unlink } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { isDeepStrictEqual as equal } from 'node:util'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { DemoError } from '../demo/catalog.mjs'
import { identifyDemoTarget } from '../demo/database.mjs'
import { expansionPlan, baseDate } from './plan.mjs'
import { runExpansion, runMediaOnly } from './database.mjs'
import media from '../../data/catalogo-midia-h.json' with { type: 'json' }

const loopback = hostname => ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
const sha256 = async (chunks) => {
    const hash = createHash('sha256')
    for await (const chunk of chunks) hash.update(chunk)
    return hash.digest('hex')
}
const privateFile = async (path) => {
    const info = path && await stat(path).catch(() => null)
    if (!info?.isFile() || !info.size || (info.mode & 0o077)) throw new DemoError('Informe um arquivo privado, não vazio, com modo 0600.')
}

async function createPrivate(path, value) {
    const handle = await open(path, 'wx', 0o600)
    try {
        await handle.writeFile(JSON.stringify(value, null, 2) + '\n')
        await handle.sync()
    } catch (error) {
        await unlink(path).catch(() => {})
        throw error
    } finally {
        await handle.close()
    }
}

async function readPrivate(path) {
    await privateFile(path)
    return JSON.parse(await readFile(path, 'utf8'))
}

async function inspectTarget(prisma, database) {
    return prisma.$transaction(async tx => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`
        return identifyDemoTarget(tx, database)
    })
}

async function backupDatabase(prisma, database, path, confirmation) {
    if (!path) throw new DemoError('Informe o caminho de um backup novo com --backup.')
    const target = await inspectTarget(prisma, database)
    if (target.confirmation !== confirmation) throw new DemoError('O destino diverge de --confirm-target.')
    const backupScript = fileURLToPath(new URL('../demo/backup.mjs', import.meta.url))
    execFileSync(process.execPath, [backupScript, path], { stdio: ['ignore', 'ignore', 'ignore'] })
    await privateFile(path)
    const contents = execFileSync('pg_restore', ['--list', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const valid = contents.split('\n').some(line => line.replace(/^;\s*dbname:\s*/, '') === target.database) &&
        ['Program', 'WorkoutSession', 'WorkoutTemplate', 'PrescriptionProfile'].every(table => contents.includes('TABLE DATA ' + target.schema + ' ' + table + ' '))
    if (!valid) throw new DemoError('O backup não contém as estruturas esperadas deste destino.')
    await createPrivate(path + '.etapa-h.json', { destination: confirmation, sha256: await sha256(createReadStream(path)) })
    console.log('Backup verificado e recibo privado gerado.')
}

async function verifyBackup(path, destination) {
    await privateFile(path)
    const receipt = await readPrivate(path + '.etapa-h.json')
    if (receipt.destination !== destination || receipt.sha256 !== await sha256(createReadStream(path))) {
        throw new DemoError('O backup diverge da confirmação de destino ou do recibo de integridade.')
    }
}

async function verifyAsset(entry, origin) {
    const response = await fetch(new URL('/media/catalogo/' + entry.file, origin), {
        redirect: 'error', signal: AbortSignal.timeout(14000)
    })
    const type = response.headers.get('content-type')?.split(';')[0].trim()
    if (!response.ok || type !== entry.mime) throw new DemoError('Mídia ainda não publicada no destino: ' + entry.file)
    async function* bounded(stream) {
        let size = 0
        for await (const part of stream) {
            size += part.length
            if (size > 2 * 1024 * 1024) throw new DemoError('Arquivo publicado maior que o permitido: ' + entry.file)
            yield part
        }
    }
    if (entry.sha256 !== await sha256(bounded(response.body))) {
        throw new DemoError('A mídia publicada diverge da versão licenciada: ' + entry.file)
    }
}

function origins(values, database) {
    const url = new URL(values['asset-origin'])
    const local = loopback(url.hostname)
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
        (url.protocol !== 'https:' && !(url.protocol === 'http:' && local && loopback(database.hostname))) ||
        (local && !loopback(database.hostname))) throw new DemoError('Informe a origem HTTPS do frontend, sem caminho ou credenciais.')
    return url.origin
}

let prisma
try {
    const { values } = parseArgs({ options: {
        'dry-run': { type: 'boolean' }, apply: { type: 'boolean' }, rollback: { type: 'boolean' },
        'make-backup': { type: 'boolean' }, 'media-only': { type: 'boolean' }, 'asset-origin': { type: 'string' }, 'confirm-target': { type: 'string' },
        backup: { type: 'string' }, journal: { type: 'string' }, help: { type: 'boolean' }
    } })
    const modes = ['dry-run', 'apply', 'rollback', 'make-backup'].filter(key => values[key])
    if (modes.length > 1) throw new DemoError('Escolha um modo.')
    const mode = modes[0] ?? 'dry-run'
    if (values.help) {
        console.log('node scripts/demo-h/cli.mjs [--dry-run|--apply|--rollback|--make-backup] [--media-only] --asset-origin URL --confirm-target DESTINO --backup CAMINHO --journal CAMINHO')
    } else {
        if (!process.env.DATABASE_URL) throw new DemoError('Configure DATABASE_URL.')
        const database = new URL(process.env.DATABASE_URL)
        if (!['postgres:', 'postgresql:'].includes(database.protocol)) throw new DemoError('Conexão PostgreSQL inválida.')
        // O cliente compartilhado carrega a configuração do servidor. O CLI não autentica nem assina tokens.
        process.env.JWT_SECRET ||= 'apenas-cli-etapa-h'
        prisma = (await import('../../dist/shared/database/prisma.js')).prisma
        const confirmTarget = values['confirm-target']
        if (mode === 'make-backup') {
            await backupDatabase(prisma, database, values.backup, confirmTarget)
        } else {
            const assetOrigin = origins(values, database)
            const mediaOnly = values['media-only']
            const selectedMedia = mediaOnly ? media.filter(row => row.batch === 'h-complemento') : media
            const header = { format: 'deshi-demo-h-v1', baseDate, destination: confirmTarget, assetOrigin,
                ...(mediaOnly && { scope: 'h-complemento' }) }
            const journalPath = values.journal
            let journal
            if (mode !== 'dry-run') {
                await verifyBackup(values.backup, confirmTarget)
                if (!journalPath) throw new DemoError('Informe --journal.')
                if (await stat(journalPath).catch(() => null)) {
                    journal = await readPrivate(journalPath)
                    const { changes, ...actual } = journal
                    if (!equal(header, actual) || !Array.isArray(changes)) throw new DemoError('Journal incompatível com o destino ou o plano.')
                }
                if (mode === 'rollback' && !journal) throw new DemoError('A reversão requer o journal original.')
                const assets = [...new Map(selectedMedia.map(row => [row.file, row])).values()]
                if (mode === 'apply') for (let i = 0; i < assets.length; i += 3) {
                    await Promise.all(assets.slice(i, i + 3).map(row => verifyAsset(row, assetOrigin)))
                }
            }
            const saveJournal = async changes => {
                if (!changes.length) return
                if (journal && !equal(changes, journal.changes)) throw new DemoError('As alterações atuais divergem do journal. Revise pelo dry-run.')
                if (!journal) await createPrivate(journalPath, { ...header, changes })
            }
            const options = { mode, confirmTarget, assetOrigin, journal, saveJournal }
            const result = mediaOnly
                ? await runMediaOnly(prisma, database, options, selectedMedia)
                : await runExpansion(prisma, database, options, await expansionPlan(), selectedMedia)
            console.log(JSON.stringify(result, null, 2))
        }
    }
} catch (error) {
    if (error instanceof DemoError) console.error(error.message)
    else console.error('Resultado não confirmado. Consulte o estado com dry-run antes de repetir.', error.code ?? error.name)
    process.exitCode = 1
} finally {
    await prisma?.$disconnect()
}
