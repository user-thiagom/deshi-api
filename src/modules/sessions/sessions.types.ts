import type { CampoConfiguracao } from '../configuracoes-atividades/configuracoes-atividades.types.js'
import type { SessionTiming } from './session-timing.js'

export type SessionStatus =
  | 'IN_PROGRESS'
  | 'PAUSED'
  | 'COMPLETED'
  | 'INTERRUPTED'

export type SessionActivityStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'PAUSED'
  | 'RESTING'
  | 'COMPLETED'
  | 'INCOMPLETE'

export interface ActivityTimeInterval {
  startedAt: Date
  endedAt?: Date
}

export interface ActivityTimeTracking {
  activeStartedAt?: Date
  activeIntervals: ActivityTimeInterval[]
  pauseStartedAt?: Date
  pauseIntervals: ActivityTimeInterval[]
  restStartedAt?: Date
  restIntervals: ActivityTimeInterval[]
  activeTimeMs: number
  pauseTimeMs: number
  restTimeMs: number
}

export interface ExecutionUnit {
  number: number
  values: Record<string, number>
  executedAt: Date
  startedAt?: Date
  durationMs?: number
  pauseMs?: number
  restMs?: number
  restEndedAt?: Date
  restRecommendedSeconds?: number
  updatedAt?: Date
  status?: 'COMPLETED'
}

export interface SessionActivity {
  activityId: string
  nome?: string
  metadataSource?: 'catalog'
  midiaUrl?: string
  grupoMuscular?: string
  order: number
  status: SessionActivityStatus
  timeTracking?: ActivityTimeTracking
  observations?: string[]
  prescribed?: Record<string, number>
  fieldSnapshot?: CampoConfiguracao[]
  timing?: SessionTiming['activities'][number]

  execution?: {
    values: Record<string, number>
    executedAt: Date
    series?: ExecutionUnit[]
    unit?: ExecutionUnit
    comment?: string
  }
}

export interface Session {
  id: string
  programId: string
  programVersion?: number
  programName?: string
  modalityId?: string
  sessionPauseIntervals?: ActivityTimeInterval[]
  timing?: Omit<SessionTiming, 'activities'>
  studentId: string
  professionalId: string
  startedAt: Date
  pauseStartedAt?: Date
  pausedDurationMs?: number
  finishedAt?: Date
  status: SessionStatus
  activities: SessionActivity[]
}

export interface EvolutionPoint {
  sessionId: string
  value: number
  executedAt: string
}

export interface ActivityMetricEvolution {
  activityId: string
  activityName?: string
  modalityId?: string
  modalityName?: string
  metric: string
  points: EvolutionPoint[]
}

export interface StudentEvolution {
  studentId: string
  evolution: ActivityMetricEvolution[]
}
