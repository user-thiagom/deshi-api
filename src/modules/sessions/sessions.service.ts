import { randomUUID } from 'node:crypto'
import { buildUnit, closeUnitRest, correctUnit, unitPlan, unitsOf } from './session-units.js'
import type { SessionHistoryScope } from './session-history-query.js'
import { withSessionTiming } from './session-timing.js'
import { definirCamposSchema } from '../configuracoes-atividades/configuracoes-atividades.schema.js'
import { validateActivityPrescription } from '../configuracoes-atividades/validate-prescription.js'
import { METRICAS, type CampoConfiguracao, type ChaveMetrica } from '../configuracoes-atividades/configuracoes-atividades.types.js'

import {
    ProgramNotFoundError,
    ProgramNotOwnedByStudentError,
    SessionNotFoundError,
    SessionNotOwnedByStudentError,
    SessionNotOwnedByProfessionalError,
    SessionActivityNotFoundError,
    InvalidActivityStateError
} from './sessions.errors.js'

import type { ProgramRepository } from '../programs/repositories/program.repository.js'
import type { ProgramCatalogRepository } from '../programs/repositories/program-catalog.repository.js'
import type { SessionRepository } from './repositories/session.repository.js'
import type { ConfiguracaoRepository } from '../configuracoes-atividades/repositories/configuracao.repository.js'
import type { AtividadeRepository } from '../atividades/repositories/atividade.repository.js'
import type { ModalidadeRepository } from '../modalidades/repositories/modalidade.repository.js'
import type {
    ActivityMetricEvolution,
    Session,
    SessionActivity,
    StudentEvolution
} from './sessions.types.js'

export class SessionsService {
    constructor(
        private readonly programRepository: ProgramRepository,
        private readonly sessionRepository: SessionRepository,
        private readonly configuracaoRepository: ConfiguracaoRepository,
        private readonly atividadeRepository?: Pick<AtividadeRepository, 'listar'>,
        private readonly modalidadeRepository?: Pick<ModalidadeRepository, 'listarCatalogo'>,
        private readonly programCatalogRepository?: Pick<ProgramCatalogRepository, 'isStudentLinkedToProfessional' | 'findActivityFields'>
    ) { }

    private async addActivityNames(session: Session): Promise<Session> {
        if (!this.atividadeRepository || session.activities.every((activity) => activity.nome)) return session

        const activities = await this.atividadeRepository.listar()
        const activitiesById = new Map(activities.map((activity) => [activity.id, activity]))

        return {
            ...session,
            activities: session.activities.map((activity) => {
                // O nome gravado identifica um snapshot. Campos opcionais ausentes também fazem parte dele.
                if (activity.nome) return activity
                const catalogActivity = activitiesById.get(activity.activityId)
                return {
                    ...activity,
                    ...(catalogActivity?.nome ? { nome: catalogActivity.nome, metadataSource: 'catalog' as const } : {}),
                    ...(!activity.midiaUrl && catalogActivity?.midiaUrl ? { midiaUrl: catalogActivity.midiaUrl } : {}),
                    ...(!activity.grupoMuscular && catalogActivity?.grupoMuscular
                        ? { grupoMuscular: catalogActivity.grupoMuscular }
                        : {})
                }
            })
        }
    }

    async startSession(
        programId: string,
        studentId: string
    ): Promise<Session> {
        const program = await this.programRepository.findById(programId)

        if (!program) {
            throw new ProgramNotFoundError()
        }

        if (program.studentId !== studentId) {
            throw new ProgramNotOwnedByStudentError()
        }

        if (this.programCatalogRepository && !await this.programCatalogRepository.isStudentLinkedToProfessional(program.professionalId, studentId)) {
            throw new ProgramNotOwnedByStudentError()
        }

        const activitiesWithoutPrescription = program.activities.filter(
            (activity) => activity.prescribed === undefined
        )
        const configuracoes = activitiesWithoutPrescription.length > 0
            ? await this.configuracaoRepository.listar()
            : []
        const catalogActivities = this.atividadeRepository
            ? new Map((await this.atividadeRepository.listar()).map((activity) => [activity.id, activity]))
            : new Map()

        const session: Session = {
            id: randomUUID(),
            programId: program.id,
            programVersion: program.version,
            programName: program.name,
            modalityId: program.modalityId,
            sessionPauseIntervals: [],
            studentId,
            professionalId: program.professionalId,
            startedAt: new Date(),
            status: 'IN_PROGRESS',
            activities: [...program.activities]
                .sort((a, b) => a.order - b.order)
                .map((activity) => {
                    const catalogActivity = catalogActivities.get(activity.activityId)
                    const configuracao = activity.prescribed === undefined
                        ? configuracoes
                            .filter((item) =>
                                item.atividadeId === activity.activityId &&
                                item.profissionalId === program.professionalId
                            )
                            .reduce<typeof configuracoes[number] | undefined>(
                                (maisRecente, atual) =>
                                    !maisRecente ||
                                    new Date(atual.atualizadoEm).getTime() >
                                        new Date(maisRecente.atualizadoEm).getTime()
                                        ? atual
                                        : maisRecente,
                                undefined
                            )
                        : undefined

                    return {
                        activityId: activity.activityId,
                        ...(catalogActivity?.nome ? { nome: catalogActivity.nome } : {}),
                        ...(catalogActivity?.midiaUrl ? { midiaUrl: catalogActivity.midiaUrl } : {}),
                        ...(catalogActivity?.grupoMuscular
                            ? { grupoMuscular: catalogActivity.grupoMuscular }
                            : {}),
                        order: activity.order,
                        status: 'PENDING' as const,
                        ...(activity.prescribed !== undefined
                            ? { prescribed: { ...activity.prescribed } }
                            : configuracao
                                ? { prescribed: { ...configuracao.valores } }
                                : {}),
                        timeTracking: {
                            activeIntervals: [],
                            pauseIntervals: [],
                            restIntervals: [],
                            activeTimeMs: 0,
                            pauseTimeMs: 0,
                            restTimeMs: 0
                        }
                    }
                })
        }

        if (this.programCatalogRepository?.findActivityFields) {
            await Promise.all(session.activities.map(async activity => {
                activity.fieldSnapshot = await this.executionFields(activity)
            }))
        }
        return this.sessionRepository.create(session)
    }

    private async executionFields(activity: SessionActivity): Promise<CampoConfiguracao[]> {
        if (activity.fieldSnapshot) return activity.fieldSnapshot
        const definition = await this.programCatalogRepository?.findActivityFields?.(activity.activityId)
        const parsed = definirCamposSchema.safeParse({ campos: definition?.campos })
        const fields: CampoConfiguracao[] = parsed.success ? parsed.data.campos : []
        const defined = new Set(fields.map(({ chave }) => chave))
        // A prescrição gravada na sessão continua utilizável se o catálogo retirar uma de suas métricas.
        for (const key of Object.keys(activity.prescribed ?? {}) as ChaveMetrica[]) {
            if (Object.hasOwn(METRICAS, key) && !defined.has(key)) {
                fields.push({ chave: key, ...METRICAS[key], obrigatorio: false })
            }
        }
        return fields
    }

    async getExecutionFields(sessionId: string, studentId: string, activityId: string) {
        const session = await this.sessionRepository.findById(sessionId)
        if (!session) throw new SessionNotFoundError()
        if (session.studentId !== studentId) throw new SessionNotOwnedByStudentError()
        const activity = session.activities.find(item => item.activityId === activityId)
        if (!activity) throw new SessionActivityNotFoundError()
        return this.executionFields(activity)
    }

    async getStudentSessionState(sessionId: string, studentId: string) {
        const session = await this.sessionRepository.findById(sessionId)
        if (!session || session.studentId !== studentId) throw new SessionNotFoundError()
        return withSessionTiming(await this.addActivityNames(session))
    }

    private async ownedActivity(sessionId: string, studentId: string, activityId: string) {
        const session = await this.sessionRepository.findById(sessionId)
        if (!session || session.studentId !== studentId) throw new SessionNotFoundError()
        this.ensureSessionInProgress(session)
        const activity = session.activities.find(item => item.activityId === activityId)
        if (!activity) throw new SessionActivityNotFoundError()
        return { session, activity }
    }

    async recordUnit(sessionId: string, studentId: string, activityId: string, number: number, values: Record<string, number>) {
        const { session, activity } = await this.ownedActivity(sessionId, studentId, activityId)
        return this.saveUnit(session, activity, number, values)
    }

    async reviseUnit(sessionId: string, studentId: string, activityId: string, number: number, revision: Date, values: Record<string, number>) {
        const { session, activity } = await this.ownedActivity(sessionId, studentId, activityId)
        if (activity.status !== 'RESTING') throw new InvalidActivityStateError('A última unidade pode ser corrigida durante o descanso.')
        correctUnit(activity, await this.executionFields(activity), number, revision, values, new Date())
        return this.sessionRepository.update(session)
    }

    private async saveUnit(session: Session, activity: SessionActivity, number: number, values: Record<string, number>, comment?: string) {
        if (activity.status !== 'IN_PROGRESS') throw new InvalidActivityStateError('Inicie ou retome esta atividade antes de registrar.')
        const fields = await this.executionFields(activity)
        const plan = unitPlan(activity, fields)
        if (number > plan.count) throw new InvalidActivityStateError('Todas as unidades previstas já foram registradas.')
        const now = new Date()
        const unit = buildUnit(session, activity, fields, number, values, now)
        this.closeOpenActivityInterval(activity, now)
        const observation = comment || activity.execution?.comment
        activity.execution = {
            values: unit.values, executedAt: now,
            ...(plan.counted ? { series: [...unitsOf(activity), unit] } : { unit }),
            ...(observation && { comment: observation })
        }
        if (number === plan.count) {
            activity.status = 'COMPLETED'
        } else {
            // Registro e início do descanso são uma única escrita. A próxima unidade depende de endRest.
            activity.status = 'RESTING'
            activity.timeTracking!.restStartedAt = now
            activity.timeTracking!.restIntervals.push({ startedAt: now })
        }
        return this.sessionRepository.update(session)
    }

    async registerExecution(
        sessionId: string,
        studentId: string,
        activityId: string,
        values: Record<string, number>,
        status: 'COMPLETED' | 'INCOMPLETE' | 'IN_PROGRESS',
        seriesNumber?: number,
        durationMs?: number,
        restMs?: number,
        comment?: string
    ): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)

        if (!session) {
            throw new SessionNotFoundError()
        }

        if (session.studentId !== studentId) {
            throw new SessionNotOwnedByStudentError()
        }

        if (session.status === 'PAUSED') {
            throw new InvalidActivityStateError(
                'Não é possível registrar execução enquanto a sessão está pausada.'
            )
        }

        const activity = session.activities.find(
            (item) => item.activityId === activityId
        )

        if (!activity) {
            throw new SessionActivityNotFoundError()
        }

        this.ensureSessionInProgress(session)
        if (activity.fieldSnapshot || this.programCatalogRepository?.findActivityFields && (await this.executionFields(activity)).length) {
            if (status === 'INCOMPLETE') throw new InvalidActivityStateError('Encerre a sessão para manter unidades pendentes.')
            // O formato anterior permanece aceito. Valores de tempo do cliente não substituem intervalos.
            const manual = Object.fromEntries(Object.entries(values).filter(([key]) => key !== 'descansoSegundos'))
            return this.saveUnit(session, activity, seriesNumber ?? 1, manual, comment)
        }
        if (this.programCatalogRepository?.findActivityFields) {
            const campos = await this.executionFields(activity)
            if (campos.length) {
                validateActivityPrescription(activityId, { atividadeId: activityId, campos }, values, false)
            }
        }

        const executedAt = new Date()
        if (seriesNumber !== undefined) {
            const series = activity.execution?.series ?? []
            if (seriesNumber > series.length + 1) {
                throw new InvalidActivityStateError('A série informada não corresponde à próxima série da atividade.')
            }
            const setRecord = { number: seriesNumber, values, executedAt, durationMs, restMs }
            if (seriesNumber === series.length + 1) series.push(setRecord)
            else series[seriesNumber - 1] = setRecord
            activity.execution = { values, executedAt, series, ...(comment ? { comment } : activity.execution?.comment ? { comment: activity.execution.comment } : {}) }
        } else {
            activity.execution = { values, executedAt, ...(comment && { comment }) }
        }
        if (status !== 'IN_PROGRESS') this.closeOpenActivityInterval(activity, executedAt)
        activity.status = status

        return this.sessionRepository.update(session)
    }

    async startActivity(
        sessionId: string,
        studentId: string,
        activityId: string
    ): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)

        if (!session) {
            throw new SessionNotFoundError()
        }

        if (session.studentId !== studentId) {
            throw new SessionNotOwnedByStudentError()
        }

        this.ensureSessionInProgress(session)

        const activity = session.activities.find(
            (item) => item.activityId === activityId
        )

        if (!activity) {
            throw new SessionActivityNotFoundError()
        }

        if (activity.status !== 'PENDING') {
            throw new InvalidActivityStateError(
                'A atividade só pode ser iniciada quando estiver pendente.'
            )
        }

        const now = new Date()

        activity.status = 'IN_PROGRESS'
        activity.timeTracking ??= {
            activeIntervals: [],
            pauseIntervals: [],
            restIntervals: [],
            activeTimeMs: 0,
            pauseTimeMs: 0,
            restTimeMs: 0
        }

        activity.timeTracking.activeStartedAt = now
        activity.timeTracking.activeIntervals.push({
            startedAt: now
        })

        return this.sessionRepository.update(session)
    }

    async pauseActivity(
        sessionId: string,
        studentId: string,
        activityId: string
    ): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)

        if (!session) {
            throw new SessionNotFoundError()
        }

        if (session.studentId !== studentId) {
            throw new SessionNotOwnedByStudentError()
        }

        this.ensureSessionInProgress(session)

        const activity = session.activities.find(
            (item) => item.activityId === activityId
        )

        if (!activity) {
            throw new SessionActivityNotFoundError()
        }

        if (activity.status !== 'IN_PROGRESS') {
            throw new InvalidActivityStateError(
                'Somente uma atividade em execução pode ser pausada.'
            )
        }

        const tracking = activity.timeTracking

        if (!tracking?.activeStartedAt) {
            throw new InvalidActivityStateError(
                'Não existe um intervalo ativo para pausar.'
            )
        }

        const now = new Date()

        const activeInterval = tracking.activeIntervals[
            tracking.activeIntervals.length - 1
        ]

        if (!activeInterval || activeInterval.endedAt) {
            throw new InvalidActivityStateError(
                'Não existe um intervalo ativo aberto.'
            )
        }

        activeInterval.endedAt = now

        tracking.activeTimeMs +=
            now.getTime() - tracking.activeStartedAt.getTime()

        tracking.activeStartedAt = undefined
        tracking.pauseStartedAt = now

        tracking.pauseIntervals.push({
            startedAt: now
        })

        activity.status = 'PAUSED'

        return this.sessionRepository.update(session)
    }

    async resumeActivity(
        sessionId: string,
        studentId: string,
        activityId: string
    ): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)

        if (!session) {
            throw new SessionNotFoundError()
        }

        if (session.studentId !== studentId) {
            throw new SessionNotOwnedByStudentError()
        }

        this.ensureSessionInProgress(session)

        const activity = session.activities.find(
            (item) => item.activityId === activityId
        )

        if (!activity) {
            throw new SessionActivityNotFoundError()
        }

        if (activity.status !== 'PAUSED') {
            throw new InvalidActivityStateError(
                'Somente uma atividade pausada pode ser retomada.'
            )
        }

        const tracking = activity.timeTracking

        if (!tracking?.pauseStartedAt) {
            throw new InvalidActivityStateError(
                'Não existe uma pausa em andamento.'
            )
        }

        const now = new Date()

        const pauseInterval = tracking.pauseIntervals[
            tracking.pauseIntervals.length - 1
        ]

        if (!pauseInterval || pauseInterval.endedAt) {
            throw new InvalidActivityStateError(
                'Não existe um intervalo de pausa aberto.'
            )
        }

        pauseInterval.endedAt = now

        tracking.pauseTimeMs +=
            now.getTime() - tracking.pauseStartedAt.getTime()

        tracking.pauseStartedAt = undefined
        tracking.activeStartedAt = now

        tracking.activeIntervals.push({
            startedAt: now
        })

        activity.status = 'IN_PROGRESS'

        return this.sessionRepository.update(session)
    }

    async startRest(
        sessionId: string,
        studentId: string,
        activityId: string
    ): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)

        if (!session) {
            throw new SessionNotFoundError()
        }

        if (session.studentId !== studentId) {
            throw new SessionNotOwnedByStudentError()
        }

        this.ensureSessionInProgress(session)

        const activity = session.activities.find(
            (item) => item.activityId === activityId
        )

        if (!activity) {
            throw new SessionActivityNotFoundError()
        }

        if (activity.status === 'RESTING' && unitsOf(activity).at(-1)?.status === 'COMPLETED') return session
        if (activity.fieldSnapshot) throw new InvalidActivityStateError('Registre a unidade antes de iniciar o descanso.')

        if (activity.status !== 'IN_PROGRESS') {
            throw new InvalidActivityStateError(
                'Somente uma atividade em execução pode iniciar um descanso.'
            )
        }

        const tracking = activity.timeTracking

        if (!tracking?.activeStartedAt) {
            throw new InvalidActivityStateError(
                'Não existe um intervalo ativo para iniciar o descanso.'
            )
        }

        const now = new Date()

        const activeInterval = tracking.activeIntervals[
            tracking.activeIntervals.length - 1
        ]

        if (!activeInterval || activeInterval.endedAt) {
            throw new InvalidActivityStateError(
                'Não existe um intervalo ativo aberto.'
            )
        }

        activeInterval.endedAt = now
        tracking.activeTimeMs +=
            now.getTime() - tracking.activeStartedAt.getTime()

        tracking.activeStartedAt = undefined
        tracking.restStartedAt = now
        tracking.restIntervals.push({ startedAt: now })

        activity.status = 'RESTING'

        return this.sessionRepository.update(session)
    }

    async endRest(
        sessionId: string,
        studentId: string,
        activityId: string
    ): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)

        if (!session) {
            throw new SessionNotFoundError()
        }

        if (session.studentId !== studentId) {
            throw new SessionNotOwnedByStudentError()
        }

        this.ensureSessionInProgress(session)

        const activity = session.activities.find(
            (item) => item.activityId === activityId
        )

        if (!activity) {
            throw new SessionActivityNotFoundError()
        }

        if (activity.status !== 'RESTING') {
            throw new InvalidActivityStateError(
                'Somente uma atividade em descanso pode encerrar o descanso.'
            )
        }

        const tracking = activity.timeTracking

        if (!tracking?.restStartedAt) {
            throw new InvalidActivityStateError(
                'Não existe um intervalo de descanso em andamento.'
            )
        }

        const now = new Date()

        const restInterval = tracking.restIntervals[
            tracking.restIntervals.length - 1
        ]

        if (!restInterval || restInterval.endedAt) {
            throw new InvalidActivityStateError(
                'Não existe um intervalo de descanso aberto.'
            )
        }

        // Encerra o intervalo de descanso
        restInterval.endedAt = now

        tracking.restTimeMs +=
            now.getTime() - tracking.restStartedAt.getTime()

        tracking.restStartedAt = undefined
        closeUnitRest(activity, now)

        // Inicia um novo intervalo ativo
        tracking.activeStartedAt = now

        tracking.activeIntervals.push({
            startedAt: now
        })

        activity.status = 'IN_PROGRESS'

        return this.sessionRepository.update(session)
    }

    private closeOpenActivityInterval(
        activity: SessionActivity,
        now: Date
    ): void {
        const tracking = activity.timeTracking

        if (!tracking) {
            return
        }

        if (activity.status === 'IN_PROGRESS') {
            const interval = tracking.activeIntervals[
                tracking.activeIntervals.length - 1
            ]

            if (tracking.activeStartedAt && interval && !interval.endedAt) {
                interval.endedAt = now

                tracking.activeTimeMs +=
                    now.getTime() - tracking.activeStartedAt.getTime()

                tracking.activeStartedAt = undefined
            }
        }

        if (activity.status === 'PAUSED') {
            const interval = tracking.pauseIntervals[
                tracking.pauseIntervals.length - 1
            ]

            if (tracking.pauseStartedAt && interval && !interval.endedAt) {
                interval.endedAt = now

                tracking.pauseTimeMs +=
                    now.getTime() - tracking.pauseStartedAt.getTime()

                tracking.pauseStartedAt = undefined
            }
        }

        if (activity.status === 'RESTING') {
            const interval = tracking.restIntervals[
                tracking.restIntervals.length - 1
            ]

            if (tracking.restStartedAt && interval && !interval.endedAt) {
                interval.endedAt = now

                tracking.restTimeMs +=
                    now.getTime() - tracking.restStartedAt.getTime()

                tracking.restStartedAt = undefined
            }
        }
    }

    private ensureSessionInProgress(session: Session): void {
        if (session.status !== 'IN_PROGRESS') {
            throw new InvalidActivityStateError(
                'A sessão precisa estar em andamento para realizar esta ação.'
            )
        }
    }

    async pauseSession(sessionId: string, studentId: string): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)
        if (!session) throw new SessionNotFoundError()
        if (session.studentId !== studentId) throw new SessionNotOwnedByStudentError()
        this.ensureSessionInProgress(session)

        const now = new Date()
        for (const activity of session.activities) {
            if (['IN_PROGRESS', 'PAUSED', 'RESTING'].includes(activity.status)) {
                this.closeOpenActivityInterval(activity, now)
            }
        }

        session.status = 'PAUSED'
        session.pauseStartedAt = now
        session.sessionPauseIntervals?.push({ startedAt: now })
        session.pausedDurationMs ??= 0
        return this.sessionRepository.update(session)
    }

    async resumeSession(sessionId: string, studentId: string): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)
        if (!session) throw new SessionNotFoundError()
        if (session.studentId !== studentId) throw new SessionNotOwnedByStudentError()
        if (session.status !== 'PAUSED' || !session.pauseStartedAt) {
            throw new InvalidActivityStateError('Somente uma sessão pausada pode ser retomada.')
        }

        const now = new Date()
        this.closeSessionPause(session, now)
        session.status = 'IN_PROGRESS'

        for (const activity of session.activities) {
            const tracking = activity.timeTracking
            if (!tracking) continue

            if (activity.status === 'IN_PROGRESS') {
                tracking.activeStartedAt = now
                tracking.activeIntervals.push({ startedAt: now })
            } else if (activity.status === 'PAUSED') {
                tracking.pauseStartedAt = now
                tracking.pauseIntervals.push({ startedAt: now })
            } else if (activity.status === 'RESTING') {
                tracking.restStartedAt = now
                tracking.restIntervals.push({ startedAt: now })
            }
        }

        return this.sessionRepository.update(session)
    }

    async completeActivity(
        sessionId: string,
        studentId: string,
        activityId: string
    ): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)

        if (!session) {
            throw new SessionNotFoundError()
        }

        if (session.studentId !== studentId) {
            throw new SessionNotOwnedByStudentError()
        }

        this.ensureSessionInProgress(session)

        const activity = session.activities.find(
            (item) => item.activityId === activityId
        )

        if (!activity) {
            throw new SessionActivityNotFoundError()
        }

        if (activity.fieldSnapshot || this.programCatalogRepository?.findActivityFields && (await this.executionFields(activity)).length) {
            throw new InvalidActivityStateError('Registre a unidade com suas métricas para concluir.')
        }

        if (
            activity.status !== 'IN_PROGRESS' &&
            activity.status !== 'PAUSED' &&
            activity.status !== 'RESTING'
        ) {
            throw new InvalidActivityStateError(
                'A atividade não pode ser concluída no estado atual.'
            )
        }

        const tracking = activity.timeTracking

        if (!tracking) {
            throw new InvalidActivityStateError(
                'Não existe controle de tempo para esta atividade.'
            )
        }

        const now = new Date()

        // Encerra o intervalo ativo, se estiver em execução
        if (activity.status === 'IN_PROGRESS') {
            const activeInterval = tracking.activeIntervals[
                tracking.activeIntervals.length - 1
            ]

            if (!tracking.activeStartedAt || !activeInterval || activeInterval.endedAt) {
                throw new InvalidActivityStateError(
                    'Não existe um intervalo ativo aberto.'
                )
            }

            activeInterval.endedAt = now

            tracking.activeTimeMs +=
                now.getTime() - tracking.activeStartedAt.getTime()

            tracking.activeStartedAt = undefined
        }

        // Encerra o intervalo de pausa, se estiver pausada
        if (activity.status === 'PAUSED') {
            const pauseInterval = tracking.pauseIntervals[
                tracking.pauseIntervals.length - 1
            ]

            if (!tracking.pauseStartedAt || !pauseInterval || pauseInterval.endedAt) {
                throw new InvalidActivityStateError(
                    'Não existe um intervalo de pausa aberto.'
                )
            }

            pauseInterval.endedAt = now

            tracking.pauseTimeMs +=
                now.getTime() - tracking.pauseStartedAt.getTime()

            tracking.pauseStartedAt = undefined
        }

        // Encerra o intervalo de descanso, se estiver descansando
        if (activity.status === 'RESTING') {
            const restInterval = tracking.restIntervals[
                tracking.restIntervals.length - 1
            ]

            if (!tracking.restStartedAt || !restInterval || restInterval.endedAt) {
                throw new InvalidActivityStateError(
                    'Não existe um intervalo de descanso aberto.'
                )
            }

            restInterval.endedAt = now

            tracking.restTimeMs +=
                now.getTime() - tracking.restStartedAt.getTime()

            tracking.restStartedAt = undefined
        }

        activity.status = 'COMPLETED'

        return this.sessionRepository.update(session)
    }

    async finishSession(
        sessionId: string,
        studentId: string
    ): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)

        if (!session) {
            throw new SessionNotFoundError()
        }

        if (session.studentId !== studentId) {
            throw new SessionNotOwnedByStudentError()
        }

        if (session.status !== 'IN_PROGRESS' && session.status !== 'PAUSED') {
            throw new InvalidActivityStateError(
                'Somente uma sessão em andamento ou pausada pode ser finalizada.'
            )
        }

        const now = new Date()
        this.closeSessionPause(session, now)

        for (const activity of session.activities) {
            if (
                activity.status === 'IN_PROGRESS' ||
                activity.status === 'PAUSED' ||
                activity.status === 'RESTING'
            ) {
                this.closeOpenActivityInterval(activity, now)
                if (activity.status === 'RESTING') closeUnitRest(activity, now)
                activity.status = 'INCOMPLETE'
            }
        }

        session.status = 'COMPLETED'
        session.finishedAt = now

        return this.sessionRepository.update(session)
    }

    async interruptSession(
        sessionId: string,
        studentId: string
    ): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)

        if (!session) {
            throw new SessionNotFoundError()
        }

        if (session.studentId !== studentId) {
            throw new SessionNotOwnedByStudentError()
        }

        if (session.status !== 'IN_PROGRESS' && session.status !== 'PAUSED') {
            throw new InvalidActivityStateError(
                'Somente uma sessão em andamento ou pausada pode ser interrompida.'
            )
        }

        const now = new Date()
        this.closeSessionPause(session, now)

        for (const activity of session.activities) {
            if (
                activity.status === 'IN_PROGRESS' ||
                activity.status === 'PAUSED' ||
                activity.status === 'RESTING'
            ) {
                this.closeOpenActivityInterval(activity, now)
                if (activity.status === 'RESTING') closeUnitRest(activity, now)
                activity.status = 'INCOMPLETE'
            }
        }

        session.status = 'INTERRUPTED'
        session.finishedAt = now

        return this.sessionRepository.update(session)
    }

    private closeSessionPause(session: Session, now: Date): void {
        if (!session.pauseStartedAt) return
        session.pausedDurationMs = (session.pausedDurationMs ?? 0)
            + Math.max(0, now.getTime() - session.pauseStartedAt.getTime())
        const interval = session.sessionPauseIntervals?.at(-1)
        if (interval && !interval.endedAt) interval.endedAt = now
        session.pauseStartedAt = undefined
    }

    async getSessionResult(
        sessionId: string,
        professionalId: string
    ): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)

        if (!session) {
            throw new SessionNotFoundError()
        }

        if (session.professionalId !== professionalId) {
            throw new SessionNotOwnedByProfessionalError()
        }

        return withSessionTiming(await this.addActivityNames(session))
    }

    async recordActivityObservation(
        sessionId: string,
        studentId: string,
        activityId: string,
        observation: string
    ): Promise<Session> {
        const session = await this.sessionRepository.findById(sessionId)

        if (!session) {
            throw new SessionNotFoundError()
        }

        if (session.studentId !== studentId) {
            throw new SessionNotOwnedByStudentError()
        }

        if (session.status !== 'IN_PROGRESS') {
            throw new InvalidActivityStateError(
                'Não é possível registrar observações em uma sessão finalizada.'
            )
        }

        const activity = session.activities.find(
            (item) => item.activityId === activityId
        )

        if (!activity) {
            throw new SessionActivityNotFoundError()
        }

        activity.observations = [...(activity.observations ?? []), observation]

        return this.sessionRepository.update(session)
    }

    async getStudentSessions(
        studentId: string,
        scope?: SessionHistoryScope
    ): Promise<Session[]> {
        const sessions = await this.sessionRepository.findByStudentId(studentId, scope)

        return this.sortSessionsByStartedAt(
            await Promise.all(sessions.map(async (session) => withSessionTiming(await this.addActivityNames(session))))
        )
    }

    async getProfessionalStudentSessions(
        studentId: string,
        professionalId: string,
        scope?: SessionHistoryScope
    ): Promise<Session[]> {
        const sessions = await this.sessionRepository.findByStudentId(studentId, { ...scope, professionalId })

        return this.sortSessionsByStartedAt(
            await Promise.all(sessions
                .filter((session) => session.professionalId === professionalId)
                .map(async (session) => withSessionTiming(await this.addActivityNames(session))))
        )
    }

    async getProfessionalStudentEvolution(
        studentId: string,
        professionalId: string,
        filters: { activityId?: string; metric?: string } = {}
    ): Promise<StudentEvolution> {
        const sessions = await this.getProfessionalStudentSessions(
            studentId,
            professionalId
        )
        const groups = new Map<string, ActivityMetricEvolution>()

        for (const session of sessions) {
            for (const activity of session.activities) {
                if (
                    !activity.execution ||
                    (filters.activityId && activity.activityId !== filters.activityId)
                ) {
                    continue
                }

                for (const [metric, value] of Object.entries(activity.execution.values)) {
                    if (filters.metric && metric !== filters.metric) {
                        continue
                    }

                    const key = JSON.stringify([activity.activityId, metric])
                    let group = groups.get(key)

                    if (!group) {
                        group = {
                            activityId: activity.activityId,
                            metric,
                            points: []
                        }
                        groups.set(key, group)
                    }

                    group.points.push({
                        sessionId: session.id,
                        value,
                        executedAt: activity.execution.executedAt.toISOString()
                    })
                }
            }
        }

        if (groups.size === 0) {
            return { studentId, evolution: [] }
        }

        if (!this.atividadeRepository || !this.modalidadeRepository) {
            throw new Error('Repositórios de atividades e modalidades não configurados.')
        }

        const [atividades, modalidades] = await Promise.all([
            this.atividadeRepository.listar(),
            this.modalidadeRepository.listarCatalogo()
        ])
        const atividadesPorId = new Map(atividades.map((atividade) => [atividade.id, atividade]))
        const modalidadesPorId = new Map(modalidades.map((modalidade) => [modalidade.id, modalidade]))

        for (const evolution of groups.values()) {
            const atividade = atividadesPorId.get(evolution.activityId)

            if (atividade) {
                evolution.activityName = atividade.nome
                evolution.modalityId = atividade.modalidadeId
                const modalidade = modalidadesPorId.get(atividade.modalidadeId)

                if (modalidade) {
                    evolution.modalityName = modalidade.nome
                }
            }

            evolution.points.sort(
                (first, second) =>
                    Date.parse(first.executedAt) -
                    Date.parse(second.executedAt)
            )
        }

        return { studentId, evolution: [...groups.values()] }
    }

    private sortSessionsByStartedAt(sessions: Session[]): Session[] {
        return [...sessions].sort(
            (first, second) =>
                second.startedAt.getTime() - first.startedAt.getTime()
        )
    }
}
