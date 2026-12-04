import { env } from '../../config/env'
import {
  ehContaDeDemonstracao,
  MENSAGEM_CONTA_DE_DEMONSTRACAO,
  MENSAGEM_DEMONSTRACAO_DESLIGADA,
} from '../constants/demonstracao'
import { AppError } from '../errors/app-error'

/** A entrada de demonstração está ligada (DEMO_LOGIN_ENABLED). Lida a cada chamada, para os testes a trocarem. */
export function demonstracaoLigada(): boolean {
  return env.DEMO_LOGIN_ENABLED
}

/** Sem a entrada de demonstração ligada, as rotas dela respondem 404, como se não existissem. */
export function exigirDemonstracaoLigada(): void {
  if (!demonstracaoLigada()) throw AppError.naoEncontrado(MENSAGEM_DEMONSTRACAO_DESLIGADA)
}

/**
 * Com a entrada de demonstração ligada, as contas dela não mudam: ninguém troca a senha, o perfil, os setores
 * ou a situação delas, nem redefine a senha. Assim, o botão de cada perfil continua entrando na mesma conta,
 * com os mesmos setores, para todos que testam. Desligada, as contas de demonstração são contas como as outras.
 */
export function protegerContaDeDemonstracao(email: string): void {
  if (demonstracaoLigada() && ehContaDeDemonstracao(email)) {
    throw AppError.conflito(MENSAGEM_CONTA_DE_DEMONSTRACAO)
  }
}
