import type { ActivityTimeInterval, Session } from './sessions.types.js'

type Span = [number, number]
const ms = (value?: Date) => value?.getTime() ?? NaN

function spans(intervals: ActivityTimeInterval[] | undefined, start: number, end: number, live: boolean): Span[] {
    return (intervals ?? []).flatMap(interval => {
        const from = Math.max(start, ms(interval.startedAt))
        const to = Math.min(end, interval.endedAt ? ms(interval.endedAt) : live ? end : NaN)
        return to > from ? [[from, to] as Span] : []
    })
}

function union(spans: Span[]): number {
    let total = 0
    let through = -Infinity
    for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
        total += Math.max(0, end - Math.max(start, through))
        through = Math.max(through, end)
    }
    return total
}

export function intervalDuration(intervals: ActivityTimeInterval[] | undefined, start: Date, end: Date, live = true) {
    return union(spans(intervals, ms(start), ms(end), live))
}

export function sessionTiming(session: Session, now = new Date()) {
    const start = ms(session.startedAt)
    const live = session.status === 'IN_PROGRESS' || session.status === 'PAUSED'
    const end = session.finishedAt ? ms(session.finishedAt) : live ? Math.max(start, ms(now)) : NaN
    const valid = Number.isFinite(start) && end >= start
    const sessionPause = spans(session.sessionPauseIntervals, start, end, live)
    const activities = session.activities.map(activity => {
        const tracking = activity.timeTracking
        const active = spans(tracking?.activeIntervals, start, end, live)
        const pause = spans(tracking?.pauseIntervals, start, end, live)
        const rest = spans(tracking?.restIntervals, start, end, live)
        const from = Math.min(...active.map(span => span[0]), ...pause.map(span => span[0]), ...rest.map(span => span[0]))
        const to = Math.max(...active.map(span => span[1]), ...pause.map(span => span[1]), ...rest.map(span => span[1]))
        const availability = active.length || pause.length || rest.length
        const terminal = ['COMPLETED', 'INCOMPLETE'].includes(activity.status)
        const metricKeys = new Set(activity.fieldSnapshot?.map(field => field.chave))
        const rounds = metricKeys.has('rounds') || metricKeys.has('duracaoRoundSegundos')
        const counter = rounds ? 'rounds' : metricKeys.has('series') ? 'series' : null
        const planned = activity.fieldSnapshot
            ? counter ? activity.prescribed?.[counter] : 1
            : activity.prescribed?.rounds ?? activity.prescribed?.series
        const performed = activity.execution?.series?.length ?? (activity.execution?.unit ? 1 : activity.fieldSnapshot && !activity.execution ? 0 : undefined)
        return {
            activityId: activity.activityId, status: activity.status, active, pause, rest, from, to,
            ...(activity.fieldSnapshot && { unitKind: counter === 'rounds' ? 'round' : counter ? 'series' : 'continuous' }),
            ...(planned !== undefined && { plannedUnits: planned }),
            ...(performed !== undefined && { performedUnits: performed }),
            ...(Number.isFinite(from) && { startedAt: new Date(from) }),
            ...(terminal && Number.isFinite(to) && { endedAt: new Date(to) }),
            ...(availability && { observedMs: to - from }),
            ...(tracking && {
                activeMs: active.length ? union(active) : tracking.activeTimeMs,
                pauseMs: pause.length ? union(pause) : tracking.pauseTimeMs,
                restMs: rest.length ? union(rest) : tracking.restTimeMs
            }),
            coverage: availability ? 'intervals' as const : tracking ? 'totals-only' as const : 'unavailable' as const
        }
    })

    const transitions: Span[] = []
    // A lacuna só é transição quando há uma conclusão e um início consecutivos na ordem da sessão.
    for (let index = 1; index < activities.length; index++) {
        const previous = activities[index - 1]
        const next = activities[index]
        if (previous.status === 'COMPLETED' && previous.endedAt && next.startedAt && next.from > previous.to) {
            transitions.push([previous.to, next.from])
        }
    }

    const distribution = { generalPauseMs: 0, activeMs: 0, activityPauseMs: 0, restMs: 0, transitionMs: 0, unclassifiedMs: 0 }
    const groups: [Exclude<keyof typeof distribution, 'unclassifiedMs'>, Span[]][] = [
        ['generalPauseMs', sessionPause],
        ['activeMs', activities.flatMap(activity => activity.active)],
        ['activityPauseMs', activities.flatMap(activity => activity.pause)],
        ['restMs', activities.flatMap(activity => activity.rest)],
        ['transitionMs', transitions],
    ]
    if (valid) {
        // Dividir pelas fronteiras dos intervalos e usar a primeira classe impede dupla contagem.
        const boundaries = [...new Set([start, end, ...groups.flatMap(([, values]) => values.flat())])].sort((a, b) => a - b)
        boundaries.slice(1).forEach((to, index) => {
            const from = boundaries[index]
            const key = groups.find(([, spans]) => spans.some(([left, right]) => left <= from && to <= right))?.[0] ?? 'unclassifiedMs'
            distribution[key] += to - from
        })
    }

    const generalPauseMs = (session.pausedDurationMs ?? 0) + (live && session.pauseStartedAt && valid ? Math.max(0, end - ms(session.pauseStartedAt)) : 0)
    return {
        plannedActivities: session.activities.length,
        completedActivities: session.activities.filter(activity => activity.status === 'COMPLETED').length,
        coverage: (!valid ? 'unavailable' : session.sessionPauseIntervals ? 'intervals' : 'legacy-partial') as 'unavailable' | 'intervals' | 'legacy-partial',
        ...(valid && {
            elapsedMs: end - start,
            ...(session.sessionPauseIntervals || session.pausedDurationMs !== undefined || session.pauseStartedAt
                ? { generalPauseMs, sessionActiveMs: Math.max(0, end - start - generalPauseMs) } : {}),
            distribution
        }),
        activities: activities.map(({ active: _active, pause: _pause, rest: _rest, from: _from, to: _to, status: _status, ...metrics }) => metrics)
    }
}
export type SessionTiming = ReturnType<typeof sessionTiming>

export function withSessionTiming(session: Session): Session {
    const { activities, ...timing } = sessionTiming(session)
    return { ...session, timing, activities: session.activities.map((activity, index) => ({ ...activity, timing: activities[index] })) }
}
