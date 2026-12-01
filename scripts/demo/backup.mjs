import 'dotenv/config'
import { open, rm } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'

const output = process.argv[2]
let handle
let created = false
try {
    if (!output || process.argv.length !== 3) throw new Error()
    const current = new URL(process.env.DATABASE_URL)
    const direct = new URL(process.env.DIRECT_URL)
    const endpoint = (url) => url.hostname.replace(/-pooler(?=\.)/, '')
    if (![current, direct].every(url => ['postgresql:', 'postgres:'].includes(url.protocol)) ||
        direct.hostname.includes('-pooler.') ||
        endpoint(current) !== endpoint(direct) || current.pathname !== direct.pathname ||
        (current.searchParams.get('schema') ?? 'public') !== (direct.searchParams.get('schema') ?? 'public')) throw new Error()

    handle = await open(output, 'wx', 0o600)
    created = true
    // Credenciais ficam no ambiente do subprocesso, fora dos argumentos e da saída.
    const result = spawnSync('pg_dump', [
        '--no-password', '--format=custom', '--schema=' + (direct.searchParams.get('schema') ?? 'public')
    ], {
        env: {
            PATH: process.env.PATH,
            PGHOST: direct.hostname,
            PGPORT: direct.port || '5432',
            PGDATABASE: decodeURIComponent(direct.pathname.slice(1)),
            PGUSER: decodeURIComponent(direct.username),
            PGPASSWORD: decodeURIComponent(direct.password),
            PGSSLMODE: direct.searchParams.get('sslmode') ?? 'prefer',
            PGCHANNELBINDING: direct.searchParams.get('channel_binding') ?? 'prefer',
            PGOPTIONS: '-c default_transaction_read_only=on'
        },
        stdio: ['ignore', handle.fd, 'pipe']
    })
    if (result.status !== 0 || !(await handle.stat()).size) throw new Error()
    console.log('Backup privado criado. Confira o arquivo com pg_restore --list.')
} catch {
    console.error('Backup não concluído. Confira o arquivo de saída, o pg_dump e a conexão direta para a mesma base.')
    process.exitCode = 1
} finally {
    await handle?.close()
    if (created && process.exitCode) await rm(output, { force: true })
}
