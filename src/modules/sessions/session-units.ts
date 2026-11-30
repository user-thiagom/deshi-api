import { ConfiguracaoError } from '../configuracoes-atividades/configuracoes-atividades.errors.js'
import { METRICAS, type CampoConfiguracao } from '../configuracoes-atividades/configuracoes-atividades.types.js'
import { validateActivityPrescription } from '../configuracoes-atividades/validate-prescription.js'
import { InvalidActivityStateError } from './sessions.errors.js'
import { intervalDuration } from './session-timing.js'
import type { ExecutionUnit, Session, SessionActivity } from './sessions.types.js'

export const unitsOf = (activity: SessionActivity): ExecutionUnit[] =>
    activity.execution?.series ?? (activity.execution?.unit ? [activity.execution.unit] : [])

export function unitPlan(activity: SessionActivity, fields: CampoConfiguracao[]) {
    const round = fields.some(({ chave }) => chave === 'rounds' || chave === 'duracaoRoundSegundos')
    const counted = round || fields.some(({ chave }) => chave === 'series')
    return { counted, count: counted ? Math.max(1, activity.prescribed?.[round ? 'rounds' : 'series'] ?? 1) : 1 }
}

function verifiedValues(activity: SessionActivity, fields: CampoConfiguracao[], input: Record<string, number>, durationMs: number) {
    const editable = fields.filter(({ chave }) => !['series', 'rounds', 'descansoSegundos'].includes(chave))
    const values = { ...input }
    // A duração medida é preservada em durationMs mesmo se o aluno corrigir o valor declarado.
    for (const field of editable) {
        if (field.chave !== 'duracaoRoundSegundos' && field.chave !== 'duracaoSegundos') continue
        if (!field.obrigatorio || Object.hasOwn(values, field.chave)) continue
        const seconds = Math.floor(durationMs / 1000)
        if (seconds >= METRICAS[field.chave].min) {
            values[field.chave] = seconds
            // Limites da meta não devem descartar um tempo efetivamente medido.
            delete (field as CampoConfiguracao).max
            field.min = METRICAS[field.chave].min
        }
    }
    if (!editable.length) {
        if (Object.keys(values).length) throw new ConfiguracaoError(400, 'A atividade não possui estas métricas de execução.')
    } else validateActivityPrescription(activity.activityId, { atividadeId: activity.activityId, campos: editable }, values)
    return values
}

export function buildUnit(session: Session, activity: SessionActivity, fields: CampoConfiguracao[], number: number, values: Record<string, number>, now: Date): ExecutionUnit {
    const units = unitsOf(activity)
    const previous = units.at(-1)
    const tracking = activity.timeTracking
    if (!tracking?.activeStartedAt || number !== units.length + 1) {
        throw new InvalidActivityStateError('Confira a unidade atual antes de registrar.')
    }
    const after = previous?.executedAt.getTime() ?? -Infinity
    const interval = (tracking.activeIntervals ?? []).find(item => !item.endedAt || item.endedAt.getTime() > after)
    if (!interval) throw new InvalidActivityStateError('Não há um intervalo ativo para esta unidade.')
    const startedAt = new Date(Math.max(after, interval.startedAt.getTime()))
    const durationMs = intervalDuration(tracking.activeIntervals, startedAt, now)
    const pauseMs = intervalDuration([...tracking.pauseIntervals, ...(session.sessionPauseIntervals ?? [])], startedAt, now, false)
    return {
        number, startedAt, executedAt: now, durationMs, pauseMs,
        values: verifiedValues(activity, fields.map(field => ({ ...field })), values, durationMs),
        ...(activity.prescribed?.descansoSegundos !== undefined && { restRecommendedSeconds: activity.prescribed.descansoSegundos }),
        status: 'COMPLETED'
    }
}

export function correctUnit(activity: SessionActivity, fields: CampoConfiguracao[], number: number, expected: Date, values: Record<string, number>, now: Date) {
    const latest = unitsOf(activity).at(-1)
    if (!latest?.status || latest.number !== number || (latest.updatedAt ?? latest.executedAt).getTime() !== expected.getTime()) {
        throw new InvalidActivityStateError('O registro mudou. Confira a última unidade.')
    }
    latest.values = verifiedValues(activity, fields.map(field => ({ ...field })), values, latest.durationMs ?? 0)
    latest.updatedAt = new Date(Math.max(now.getTime(), expected.getTime() + 1))
    activity.execution!.values = latest.values
}

// Somente o descanso posterior a esta unidade é atribuído a ela. A pausa geral interrompe o intervalo.
export function closeUnitRest(activity: SessionActivity, now: Date) {
    const latest = unitsOf(activity).at(-1)
    if (!latest?.status || latest.restEndedAt) return
    latest.restMs = intervalDuration(activity.timeTracking?.restIntervals, latest.executedAt, now, false)
    latest.restEndedAt = now
}
