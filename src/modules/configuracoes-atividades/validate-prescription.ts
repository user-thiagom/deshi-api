import { ConfiguracaoError } from './configuracoes-atividades.errors.js'
import { definirCamposSchema } from './configuracoes-atividades.schema.js'
import { METRICAS, type CamposAtividade } from './configuracoes-atividades.types.js'

export function validateActivityPrescription(activityId: string, definition: CamposAtividade | null, prescribed: unknown, complete = true): void {
    if (!definition || definition.atividadeId !== activityId) {
        throw new ConfiguracaoError(409, `Defina os campos da atividade '${activityId}' antes de prescrevê-la.`)
    }
    const { campos } = definirCamposSchema.parse({ campos: definition.campos })
    const values: unknown = prescribed ?? {}
    if (values === null || typeof values !== 'object' || Array.isArray(values)) {
        throw new ConfiguracaoError(400, 'Valores prescritos inválidos.')
    }

    for (const [key, value] of Object.entries(values)) {
        const field = campos.find((item) => item.chave === key)
        if (!field || !Object.hasOwn(METRICAS, key)) {
            throw new ConfiguracaoError(400, `Parâmetro não permitido: ${key}.`)
        }
        if (typeof value !== 'number' || !Number.isFinite(value) ||
            (field.tipo !== 'decimal' && !Number.isSafeInteger(value))) {
            throw new ConfiguracaoError(400, `Tipo inválido: ${key}.`)
        }
        if (value < (field.min ?? METRICAS[field.chave].min) ||
            (field.max !== undefined && value > field.max)) {
            throw new ConfiguracaoError(400, `Valor fora dos limites: ${key}.`)
        }
    }

    const missing = complete && campos.find(({ obrigatorio, chave }) => obrigatorio && !Object.hasOwn(values, chave))
    if (missing) throw new ConfiguracaoError(400, `Parâmetro obrigatório: ${missing.chave}.`)
}
