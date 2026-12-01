import 'dotenv/config'
import { parseArgs } from 'node:util'
import { catalogFiles, DemoError } from './catalog.mjs'
import { runDemo } from './database.mjs'

let prisma
try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: {
        'dry-run': { type: 'boolean' }, apply: { type: 'boolean' }, remove: { type: 'boolean' },
        'base-date': { type: 'string' }, 'confirm-target': { type: 'string' }, backup: { type: 'string' },
        'core-only': { type: 'boolean' }, help: { type: 'boolean' }
    } })
    if (values.help) {
        console.log('node scripts/demo/cli.mjs <catalog|demo> [--dry-run|--apply|--remove] [--base-date AAAA-MM-DD] [--confirm-target DESTINO] [--backup ARQUIVO] [--core-only]')
    } else {
        const [scope] = positionals
        if (positionals.length !== 1 || !['catalog','demo'].includes(scope)) throw new DemoError('Escolha catalog ou demo.')
        if (['dry-run', 'apply', 'remove'].filter(key => values[key]).length > 1) throw new DemoError('Escolha apenas um modo.')
        if (scope === 'catalog' && values.remove) throw new DemoError('O catálogo é compartilhado. A remoção é exclusiva dos dados de demonstração.')
        if (values.remove && values['core-only']) throw new DemoError('A remoção precisa conferir todos os dados vinculados.')
        const date = values['base-date']
        const baseDate = date ? new Date(date + 'T00:00:00.000Z') : null
        if (scope === 'demo' && (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ||
            !Number.isFinite(baseDate?.getTime()) || baseDate.toISOString().slice(0, 10) !== date || baseDate > new Date())) {
            throw new DemoError('Informe --base-date como data UTC válida, hoje ou anterior, no formato AAAA-MM-DD.')
        }
        if (!process.env.DATABASE_URL) throw new DemoError('Configure DATABASE_URL antes de executar.')
        const url = new URL(process.env.DATABASE_URL)
        if (!['postgresql:', 'postgres:'].includes(url.protocol)) throw new DemoError('Conexão PostgreSQL inválida.')
        prisma = (await import('../../dist/shared/database/prisma.js')).prisma
        const result = await runDemo(prisma, await catalogFiles(), url, {
            scope, baseDate, action: values.apply ? 'apply' : values.remove ? 'remove' : 'dry-run',
            confirmTarget: values['confirm-target'], backup: values.backup, coreOnly: values['core-only']
        })
        console.log(JSON.stringify(result, null, 2))
    }
} catch (error) {
    if (error instanceof DemoError) console.error(error.message)
    else console.error('Resultado da operação não confirmado. Confira a configuração e repita o dry-run.', error.code ?? error.name)
    process.exitCode = 1
} finally {
    await prisma?.$disconnect()
}
