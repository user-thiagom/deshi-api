import type { SessionHistoryScope } from '../session-history-query.js'
import type { Session } from '../sessions.types.js'

export interface SessionRepository {
  create(session: Session): Promise<Session>
  findById(id: string): Promise<Session | null>
  findByStudentId(studentId: string, scope?: SessionHistoryScope): Promise<Session[]>
  findByProfessionalId(professionalId: string): Promise<Session[]>
  update(session: Session): Promise<Session>
}
