import type { CamposAtividade } from '../../configuracoes-atividades/configuracoes-atividades.types.js'
import { Atividade } from '../atividades.types.js'

export interface AtividadeRepository {
    buscarPorId?(id: string): Promise<Atividade | null>
    listar(): Promise<Atividade[]>
    criar(atividade: Atividade): Promise<void>
    atualizar(atividade: Atividade): Promise<boolean>
}

export interface PersonalizacaoAtividadeRepository extends AtividadeRepository {
    buscarPorId(id: string): Promise<Atividade | null>
    criarCopia(atividade: Extract<Atividade, { origem: 'PERSONALIZADA' }>, campos: CamposAtividade['campos'], metas?: Record<string, number>): Promise<void>
    estaEmUso(id: string): Promise<boolean>
}
