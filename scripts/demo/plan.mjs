import { createHash } from 'node:crypto'
import { buildUnit, closeUnitRest, unitPlan } from '../../dist/modules/sessions/session-units.js'
import { definirCamposSchema } from '../../dist/modules/configuracoes-atividades/configuracoes-atividades.schema.js'
import { validateActivityPrescription } from '../../dist/modules/configuracoes-atividades/validate-prescription.js'

export const dayMs = 86400000
const seed = 'deshi-demo-f-v1'
const day = (base, offset) => new Date(base.valueOf() + offset * dayMs)
const sigmoid = [0, .12, .05, .32, .49, .46, .66, .62, .85, .81, .93, 1]
const variation = [0, 1, -1, 0, 2, -2, 0, 1]
const scale = (value, step = .1) => Number((Math.round(value / step) * step).toFixed(2))
const latest = value => value.at(-1)

export function demoId(...parts) {
    const bytes = createHash('sha1').update([seed, ...parts].join('|')).digest().subarray(0, 16)
    bytes[6] = (bytes[6] & 15) | 0x50
    bytes[8] = (bytes[8] & 63) | 0x80
    const h = bytes.toString('hex')
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-')
}

function random(student, i, metric, max) {
    return createHash('sha256').update([seed, student, i, metric].join('|')).digest().readUInt32BE(0) % max
}

const coaches = [
    ['rafael', 'Rafael Almeida', ['Musculação', 'CrossFit']],
    ['andre', 'André Ribeiro', ['Boxe', 'Muay Thai', 'Natação', 'Tênis', 'Yoga']]
]
const students = [
    { key: 'lucas', coach: 'rafael', name: 'Lucas Martins', age: 24, gender: 'MALE', height: 177, weight: [68.2, 72.4], count: 64,
        reference: [30, 35, 37.5, 37.5, 42.5, 40, 47.5, 52.5], metric: 'cargaKg',
        programs: [
            ['Superiores A', 'Musculação', 'Supino reto', 'Remada Curvada com Barra', 'Supino Alternado com Halteres'],
            ['Inferiores B', 'Musculação', 'Agachamento livre', 'Leg Press'],
            ['Superiores C', 'Musculação', 'Supino Alternado com Halteres', 'Remada Curvada com Barra', 'Desenvolvimento de Ombro no Banco com Halteres']
        ] },
    { key: 'mariana', coach: 'rafael', name: 'Mariana Costa', age: 27, gender: 'FEMALE', height: 165, weight: [84.6, 78.2], count: 48,
        bodyAnchors: [84.6, 83.5, 82.7, 83.1, 81.4, 80.6, 79.9, 78.2],
        programs: [
            ['Full body A', 'Musculação', 'Agachamento livre', 'Supino Alternado com Halteres'],
            ['Full body B', 'Musculação', 'Leg Press', 'Remada Curvada com Barra', 'Supino reto'],
            ['Condicionamento', 'CrossFit', 'Burpee', 'Agachamento com peso corporal']
        ] },
    { key: 'pedro', coach: 'rafael', name: 'Pedro Henrique', age: 32, gender: 'MALE', height: 182, weight: [85.3, 87.1], count: 48,
        reference: [70, 80, 85, 95, 75, 90, 100, 110], metric: 'cargaKg',
        programs: [
            ['Força A', 'Musculação', 'Levantamento Terra', 'Leg Press'],
            ['Força B', 'Musculação', 'Supino reto', 'Remada Curvada com Barra'],
            ['Treino complementar', 'Musculação', 'Levantamento Terra Romeno', 'Agachamento livre']
        ] },
    { key: 'beatriz', coach: 'rafael', name: 'Beatriz Santos', age: 23, gender: 'FEMALE', height: 168, weight: [61.5, 62.3], count: 44,
        reference: [3, 4, 4, 5], metric: 'rounds',
        programs: [
            ['CrossFit', 'CrossFit', 'Circuito de burpees e agachamentos', 'Salto na caixa'],
            ['Circuito funcional A', 'CrossFit', 'Burpee', 'Swing com kettlebell'],
            ['Circuito funcional B', 'CrossFit', 'Passada alternada (CrossFit)', 'Agachamento com peso corporal']
        ] },
    { key: 'gabriel', coach: 'andre', name: 'Gabriel Lima', age: 25, gender: 'MALE', height: 179, weight: [79.2, 76.8], count: 48,
        reference: [125, 110, 97, 92], metric: 'descansoSegundos',
        programs: [
            ['Resistência em rounds', 'Boxe', 'Sombra de boxe', 'Saco: jab e direto'],
            ['Técnica de boxe', 'Boxe', 'Jab', 'Direto', 'Combinação jab-direto'],
            ['Fundamentos de Muay Thai', 'Muay Thai', 'Chute circular', 'Teep', 'Joelhada frontal']
        ] },
    { key: 'camila', coach: 'andre', name: 'Camila Ferreira', age: 26, gender: 'FEMALE', height: 170, weight: [65.1, 64.7], count: 36,
        reference: [600, 850, 800, 1400], metric: 'distanciaMetros',
        programs: [
            ['Resistência', 'Natação', 'Crawl de resistência'],
            ['Técnica de crawl', 'Natação', 'Educativo de crawl com prancha', 'Tiro de crawl', 'Nado crawl']
        ] },
    { key: 'bruno', coach: 'andre', name: 'Bruno Oliveira', age: 30, gender: 'MALE', height: 180, weight: [81.4, 80.8], count: 32,
        reference: [45, 62, 58, 80], metric: 'quantidade',
        programs: [
            ['Saque', 'Tênis', 'Saque'],
            ['Fundamentos técnicos', 'Tênis', 'Forehand', 'Backhand', 'Voleio']
        ] },
    { key: 'juliana', coach: 'andre', name: 'Juliana Melo', age: 29, gender: 'FEMALE', height: 164, weight: [59.8, 59.5], count: 36,
        reference: [18, 25, 23, 35].map(minutes => minutes * 60), metric: 'duracaoSegundos',
        programs: [
            ['Mobilidade', 'Yoga', 'Saudação ao sol'],
            ['Equilíbrio', 'Yoga', 'Postura da árvore', 'Postura da cadeira'],
            ['Sequência de posturas', 'Yoga', 'Gato-vaca', 'Postura do corredor', 'Postura da criança']
        ] }
]

const privateTemplates = {
    rafael: [
        ['Full body A', 'Musculação', 'Supino reto', 'Agachamento livre', 'Remada Curvada com Barra'],
        ['Full body B', 'Musculação', 'Leg Press', 'Supino Alternado com Halteres'],
        ['Superiores', 'Musculação', 'Supino Alternado com Halteres', 'Remada Curvada com Barra'],
        ['Inferiores', 'Musculação', 'Leg Press', 'Agachamento livre'],
        ['Hipertrofia ABC', 'Musculação', 'Supino reto', 'Remada Curvada com Barra', 'Leg Press'],
        ['Treino de força', 'Musculação', 'Levantamento Terra', 'Supino reto'],
        ['Circuito funcional', 'CrossFit', 'Burpee', 'Swing com kettlebell']
    ],
    andre: [
        ['Boxe técnico', 'Boxe', 'Jab', 'Direto', 'Sombra de boxe'],
        ['Boxe de resistência', 'Boxe', 'Sombra de boxe', 'Saco: jab e direto'],
        ['Muay Thai fundamentos', 'Muay Thai', 'Teep', 'Defesa de chute (check)'],
        ['Muay Thai combinações', 'Muay Thai', 'Combinação de teep e chute circular', 'Joelhada frontal'],
        ['Natação técnica', 'Natação', 'Educativo de crawl com prancha', 'Nado crawl'],
        ['Natação resistência', 'Natação', 'Crawl de resistência', 'Tiro de crawl'],
        ['Tênis fundamentos', 'Tênis', 'Forehand', 'Backhand', 'Voleio'],
        ['Tênis saque', 'Tênis', 'Saque', 'Saque em alvos'],
        ['Yoga mobilidade', 'Yoga', 'Gato-vaca', 'Postura do corredor'],
        ['Yoga equilíbrio', 'Yoga', 'Postura da cadeira', 'Postura da árvore']
    ]
}

export function requiredActivities() {
    return [...new Set(students.flatMap(student => student.programs.flatMap(spec => spec.slice(2)))
        .concat(Object.values(privateTemplates).flatMap(list => list.flatMap(spec => spec.slice(2)))))]
}

function validate({ id, fields }, values, complete = true) {
    validateActivityPrescription(id, { atividadeId: id, campos: fields }, values, complete)
}

function prescriptionFor(row, activityOrder, version, studentKey, primary, openLoad = true) {
    const groups = {
        series: version > 1 ? 4 : 3, repeticoes: studentKey === 'pedro' ? version === 1 ? 6 : 4 : 8 + activityOrder % 2 * 2,
        cargaKg: openLoad ? undefined : studentKey === 'pedro' ? 75 : 25,
        rounds: primary && studentKey === 'beatriz' ? 5 : 3, duracaoRoundSegundos: 90,
        descansoSegundos: row.modality === 'Tênis' ? undefined : 90,
        distanciaMetros: row.name === 'Crawl de resistência' ? 800 : row.name === 'Tiro de crawl' ? 50 : 150,
        duracaoSegundos: row.name === 'Crawl de resistência' ? 1200 : primary && studentKey === 'juliana' ? 1200 : row.modality === 'Yoga' ? 240 : undefined,
        quantidade: row.modality === 'Natação' ? undefined : row.modality === 'Yoga' ? 4 : row.modality === 'CrossFit' ? 15 : 48
    }
    const values = Object.fromEntries(row.fields.flatMap(({ chave, obrigatorio }) => {
        const value = groups[chave]
        return value !== undefined || obrigatorio ? [[chave, value]] : []
    }))
    validate(row, values)
    return values
}

function birthday(base, age, month, dom) {
    const result = new Date(Date.UTC(base.getUTCFullYear() - age, month - 1, dom))
    if (result.valueOf() > Date.UTC(base.getUTCFullYear() - age, base.getUTCMonth(), base.getUTCDate())) {
        result.setUTCFullYear(result.getUTCFullYear() - 1)
    }
    return result
}

function weightFor(student, index) {
    if (student.bodyAnchors) {
        const anchors = [0, 2, 3, 5, 6, 8, 9, 11]
        const next = anchors.findIndex(i => i >= index)
        if (anchors[next] === index) return student.bodyAnchors[next]
        return scale((student.bodyAnchors[next - 1] + student.bodyAnchors[next]) / 2)
    }
    if (index === 0 || index === 11) return student.weight[index ? 1 : 0]
    const [from, to] = student.weight
    return scale(from + (to - from) * sigmoid[index] + variation[index % variation.length] * .08)
}

function dataForUnit(source, activity, i, number, position, ref, activeSeconds, strength) {
    const result = {}
    const prescribed = activity.prescribed
    for (const { chave, obrigatorio } of source.fields) {
        switch (chave) {
            case 'repeticoes':
                result.repeticoes = Math.max(1, prescribed.repeticoes + variation[(i + number + position) % variation.length])
                break
            case 'cargaKg':
                // Carga realizada é registrada independentemente da existência de uma meta de carga.
                result.cargaKg = Math.max(0, strength - (number % 3 === 1 ? 2.5 : 0))
                break
            case 'distanciaMetros':
                result.distanciaMetros = ref?.metric === chave ? ref.value :
                    Math.max(15, prescribed.distanciaMetros + variation[(i + number) % variation.length] * (source.name === 'Crawl de resistência' ? 50 : 5))
                break
            case 'quantidade':
                if (ref?.metric === chave) result.quantidade = ref.value
                else if (prescribed.quantidade !== undefined || obrigatorio) {
                    result.quantidade = Math.max(1, (prescribed.quantidade ?? 1) + variation[(i + number) % variation.length])
                }
                break
            case 'duracaoSegundos':
                if (!obrigatorio && ['Natação', 'Tênis'].includes(source.modality)) result.duracaoSegundos = activeSeconds
                break
        }
    }
    return result
}

function historicalSession({ student, id, owner, program, title, startedAt, i, primary, ref, sources, version }) {
    const incomplete = !ref && (i % 11 === 5 || i % 17 === 8)
    const interrupted = incomplete && i % 17 === 8
    const session = {
        id, programId: program.id, studentId: program.studentId, professionalId: owner, programVersion: version,
        programName: title, modalityId: program.modalityId, startedAt, status: interrupted ? 'INTERRUPTED' : 'COMPLETED',
        pausedDurationMs: 0, sessionPauseIntervals: [], activities: []
    }
    let cursor = startedAt.valueOf()
    const advance = seconds => { cursor += seconds * 1000; return new Date(cursor) }
    const interval = (startedAt, endedAt) => ({ startedAt, endedAt })
    function activeUnits(source, activity, position) {
        const counts = unitPlan(activity, source.fields)
        const emphasis = position === 0 ? ref : null
        const lastActivity = position === sources.length - 1
        const count = emphasis?.metric === 'rounds' ? emphasis.value :
            incomplete && lastActivity ? Math.max(0, counts.count - (i % 2 ? counts.count : 1)) : counts.count
        const tracking = activity.timeTracking
        const strength = emphasis?.metric === 'cargaKg' ? emphasis.value :
            scale((student.key === 'pedro' ? 55 : student.key === 'lucas' ? 23 : 13) + Math.floor(i / 6) * 2.5 +
                position * 2.5 + variation[i % variation.length] * 2.5, 2.5)
        for (let n = 1; n <= count; n++) {
            const prescribed = activity.prescribed
            const durationMetric = ['duracaoRoundSegundos', 'duracaoSegundos'].find(key => Object.hasOwn(prescribed, key))
            const fitDistance = emphasis?.metric === 'distanciaMetros' ? emphasis.value : prescribed.distanciaMetros
            const seconds = emphasis?.metric === 'duracaoSegundos' ? emphasis.value : fitDistance !== undefined ?
                Math.round(fitDistance * (1.55 + (i % 5) * .08)) : durationMetric ?
                Math.max(10, prescribed[durationMetric] + variation[(i + n) % variation.length] * 10) : 25 + random(student.key, i + n, source.id, 36)
            const start = new Date(cursor)
            tracking.activeStartedAt = start
            const paused = !ref && position === 0 && n === 1 && i % 8 === 3
            if (paused) {
                const firstSeconds = Math.floor(seconds / 2)
                const pauseStart = advance(firstSeconds)
                const pauseEnd = advance(14 + i % 8)
                tracking.activeIntervals.push(interval(start, pauseStart))
                if (Math.floor(i / 8) % 2) tracking.pauseIntervals.push(interval(pauseStart, pauseEnd))
                else {
                    session.sessionPauseIntervals.push(interval(pauseStart, pauseEnd))
                    session.pausedDurationMs += pauseEnd - pauseStart
                }
                tracking.activeIntervals.push(interval(pauseEnd, advance(seconds - firstSeconds)))
            } else tracking.activeIntervals.push(interval(start, advance(seconds)))
            const values = dataForUnit(source, activity, i, n, position, emphasis, seconds, strength)
            const unit = buildUnit(session, activity, source.fields, n, values, new Date(cursor))
            if (counts.counted) {
                const previous = activity.execution?.series ?? []
                activity.execution = { values: unit.values, executedAt: unit.executedAt, series: [...previous, unit] }
            } else activity.execution = { values: unit.values, executedAt: unit.executedAt, unit }
            delete tracking.activeStartedAt
            // Um descanso só existe quando houve início da próxima unidade.
            if (n < count) {
                const rest = ref?.metric === 'descansoSegundos' ? ref.value + (n % 2 ? 8 : -8) :
                    Math.max(0, (prescribed.descansoSegundos ?? 45) + variation[(i + n + position) % variation.length] * 14)
                tracking.restIntervals.push(interval(new Date(cursor), advance(rest)))
                closeUnitRest(activity, new Date(cursor))
            }
        }
        activity.status = count === counts.count ? 'COMPLETED' : 'INCOMPLETE'
        for (const type of ['active', 'pause', 'rest']) {
            tracking[type + 'TimeMs'] = tracking[type + 'Intervals'].reduce((sum, t) => sum + (t.endedAt - t.startedAt), 0)
        }
    }

    for (const [position, source] of sources.entries()) {
        const activity = {
            activityId: source.id, order: position + 1, status: 'PENDING', nome: source.name,
            midiaUrl: source.mediaUrl ?? undefined, grupoMuscular: source.muscleGroup ?? undefined,
            fieldSnapshot: source.fields, timeTracking: {
                activeIntervals: [], restIntervals: [], pauseIntervals: [], activeTimeMs: 0, restTimeMs: 0, pauseTimeMs: 0
            },
            prescribed: prescriptionFor(source, position, version, student.key, primary, i % 5 !== 2 || position === 1),
            ...(position === 0 && i % 13 === 0 && { observations: ['Registro fictício de demonstração.'] })
        }
        session.activities.push(activity)
        if (position > 0) advance(20 + random(student.key, i, source.id, 45))
        activeUnits(source, activity, position)
    }
    session.finishedAt = new Date(Math.max(cursor, startedAt.valueOf() + 1000))
    return session
}

export function createPlan(base, modalities, catalog, official) {
    const baseKey = base.toISOString().slice(0, 10)
    const id = (...parts) => demoId(baseKey, ...parts)
    const at = day(base, -119)
    const modalityIds = new Map(modalities.map(row => [row.name, row.id]))
    const byName = new Map(catalog.map(row => [row.name, {
        ...row, modality: modalities.find(item => item.id === row.modalityId)?.name,
        fields: definirCamposSchema.parse({ campos: row.fieldDefinition?.fields }).campos
    }]))
    const identify = (key, name, profile, birthDate, gender) =>
        ({ id: id('user', key), name, email: key + '@deshi.test', profile, birthDate, gender, createdAt: at, updatedAt: base })
    const resolve = ([, modality, ...names]) => names.map(name => {
        const row = byName.get(name)
        if (!row || row.modalityId !== modalityIds.get(modality) || row.origin !== 'PADRAO') throw new Error('Atividade padrão incompatível: ' + name)
        return row
    })
    const owners = new Map(coaches.map(([key, name]) => [key, identify(key, name, 'PROFESSIONAL', birthday(base, 35, 5, 10), 'MALE')]))
    const plan = {
        users: [...owners.values()], selections: [], links: [], programs: [], programItems: [], sessions: [], weights: [],
        templates: [], templateItems: [], profiles: [], scenarios: {}
    }
    for (const [coach, , modalities] of coaches) {
        const professionalId = owners.get(coach).id
        for (const modality of modalities) plan.selections.push({ professionalId, modalityId: modalityIds.get(modality) })
        for (const [index, entry] of privateTemplates[coach].entries()) {
            const [name, modality] = entry
            const templateId = id('template', coach, index)
            plan.templates.push({ id: templateId, professionalId, modalityId: modalityIds.get(modality), name,
                description: 'Modelo fictício para demonstração. Revise as metas antes de reutilizar.', createdAt: at, updatedAt: base })
            for (const [position, row] of resolve(entry).entries()) {
                plan.templateItems.push({ templateId, activityId: row.id, order: position + 1, prescribed: prescriptionFor(row, position, 1, '', false) })
            }
            if (!plan.profiles.some(row => row.professionalId === professionalId && row.modalityId === modalityIds.get(modality))) {
                const candidate = official.find(item => item.modalidadeId === modalityIds.get(modality) && item.atividades.some(item => item.valores))
                const values = candidate ? { ...candidate.atividades.find(item => item.valores).valores } : { series: 3, repeticoes: 10, descansoSegundos: 90 }
                delete values.cargaKg
                plan.profiles.push({ id: id('profile', coach, modality), professionalId, modalityId: modalityIds.get(modality),
                    name: 'Metas de demonstração · ' + modality, values, createdAt: at, updatedAt: base })
            }
        }
    }

    for (const [studentIndex, student] of students.entries()) {
        const owner = owners.get(student.coach).id
        const user = identify(student.key, student.name, 'STUDENT', birthday(base, student.age, studentIndex + 1, 17), student.gender)
        const studentId = user.id
        plan.links.push({ id: id('link', student.key), professionalId: owner, studentId, status: 'ATIVO', createdAt: at, updatedAt: at })
        const weights = Array.from({ length: 12 }, (_, index) => {
            const weightKg = weightFor(student, index)
            return { id: id('weight', student.key, index), studentId, weightKg, heightCm: student.height,
                bmi: scale(weightKg / (student.height / 100) ** 2, .01), recordedAt: day(base, -118 + Math.floor(index * 117 / 11)) }
        })
        plan.users.push({ ...user, weightKg: latest(weights).weightKg, heightCm: student.height, bodyMetricsUpdatedAt: latest(weights).recordedAt })
        plan.weights.push(...weights)

        const programs = student.programs.map((entry, index) => {
            const [name, modality] = entry
            const version = student.key === 'pedro' && index === 0 ? 2 : 1
            const program = { id: id('program', student.key, index), studentId, professionalId: owner, name: name + ' · Demonstração',
                modalityId: modalityIds.get(modality), version, createdAt: at }
            const sources = resolve(entry)
            plan.programs.push(program)
            plan.programItems.push(...sources.map((row, position) => ({
                programId: program.id, order: position + 1, activityId: row.id, prescribed: prescriptionFor(row, position, version, student.key, index === 0)
            })))
            return { program, sources }
        })
        const referencePoints = Array.from({ length: student.count }, (_, i) => i)
            .filter(i => i % programs.length === 0).slice(-(student.reference?.length ?? 1))
        const scenario = { email: user.email, programs: programs.map(({ program }) => ({ id: program.id, name: program.name })),
            series: [], highlight: null, partial: null, liveProgram: programs[student.key === 'lucas' ? 2 : 0].program.id }
        let priorDay = -120
        for (let i = 0; i < student.count; i++) {
            const offset = Math.max(priorDay + 1, -119 + Math.floor(i * 116 / (student.count - 1)) + random(student.key, i, 'day', 2))
            priorDay = offset
            const slot = i % programs.length
            const primary = slot === 0
            const { program, sources } = programs[slot]
            const referenceIndex = referencePoints.indexOf(i)
            const ref = student.reference && referenceIndex >= 0 ? { metric: student.metric, value: student.reference[referenceIndex] } : null
            const version = program.version === 2 && i < student.count * .68 ? 1 : program.version
            const startedAt = new Date(day(base, offset).valueOf() + (8 + random(student.key, i, 'hour', 10)) * 3600000)
            const session = historicalSession({ student, id: id('session', student.key, i), owner, program, startedAt, i,
                primary, ref, version, sources, title: version !== program.version ? 'Força A · Ciclo de base · Demonstração' : program.name })
            plan.sessions.push(session)
            if (ref) scenario.series.push({ id: session.id, date: startedAt.toISOString(), programVersion: version, ...ref })
            if (session.activities.every(item => item.status === 'COMPLETED') && primary) scenario.highlight = session.id
            if (session.status === 'COMPLETED' && session.activities.some(item => item.status !== 'COMPLETED')) scenario.partial = session.id
        }
        plan.scenarios[student.key] = scenario
    }
    return plan
}
