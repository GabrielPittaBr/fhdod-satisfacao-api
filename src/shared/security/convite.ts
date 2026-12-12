import { randomBytes, randomInt } from 'node:crypto'
import { VALIDADE_DO_CONVITE_MS } from '../rules/convite'
import { hashDoToken } from './tokens'

const ALGARISMOS_DO_CODIGO = 6

/** O que o banco guarda do convite: só os hashes e a validade. */
export interface RegistroDoConvite {
  tokenHash: string
  codigoHash: string
  expiraEm: Date
}

/**
 * O hash do código, calculado junto com o token: são só 1 milhão de códigos, e sem o token, que não está no banco,
 * testar todos não leva a nada.
 */
export function hashDoCodigo(token: string, codigoDeAcesso: string): string {
  return hashDoToken(`${token}:${codigoDeAcesso}`)
}

/**
 * Um convite novo: o que só aparece na resposta que o cria (`convite`) e o que vai para o banco (`registro`). O
 * token vai em hexadecimal, e não no base64url do `gerarTokenOpaco`, porque o WhatsApp pode ler o `_` como
 * formatação ou cortar o `-` do fim do link.
 */
export function gerarConvite() {
  const token = randomBytes(32).toString('hex')
  const codigoDeAcesso = String(randomInt(10 ** ALGARISMOS_DO_CODIGO)).padStart(ALGARISMOS_DO_CODIGO, '0')
  const expiraEm = new Date(Date.now() + VALIDADE_DO_CONVITE_MS)
  const registro: RegistroDoConvite = {
    tokenHash: hashDoToken(token),
    codigoHash: hashDoCodigo(token, codigoDeAcesso),
    expiraEm,
  }
  return { convite: { token, codigoDeAcesso, expiraEm: expiraEm.toISOString() }, registro }
}
