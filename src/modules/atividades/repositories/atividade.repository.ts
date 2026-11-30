import { Atividade } from '../atividades.types.js'

export interface AtividadeRepository {
    buscarPorId?(id: string): Promise<Atividade | null>
    listar(): Promise<Atividade[]>
    criar(atividade: Atividade): Promise<void>
    atualizar(atividade: Atividade): Promise<boolean>
}
