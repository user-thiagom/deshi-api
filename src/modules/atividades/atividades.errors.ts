export class ModalidadeDaAtividadeNaoEncontradaError extends Error {
    constructor() {
        super('A modalidade informada não existe.')
        this.name = 'ModalidadeDaAtividadeNaoEncontradaError'
    }
}

export class AtividadeError extends Error {
    constructor(public readonly statusCode: number, message: string) {
        super(message)
        this.name = 'AtividadeError'
    }
}
