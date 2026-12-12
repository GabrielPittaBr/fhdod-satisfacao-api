import { createHmac, hkdfSync, randomInt } from 'node:crypto'
import { env } from '../../config/env'
import { ALGARISMOS_DO_CODIGO_DA_TELA } from '../rules/codigo-da-tela'

/**
 * A chave do HMAC dos códigos das telas, derivada (HKDF) do `JWT_ACCESS_SECRET`, com um rótulo só dela: a API
 * não precisa de mais uma variável, e a chave do HMAC não é a que assina os tokens de acesso. Trocar o segredo
 * invalida os códigos que ainda não foram usados, que vencem em 1 hora de qualquer jeito.
 */
const CHAVE = Buffer.from(hkdfSync('sha256', env.JWT_ACCESS_SECRET, '', 'fhdod:codigo-da-tela-de-tv', 32))

/**
 * O código de 6 números que ativa uma tela de TV. Num objeto, e não em funções soltas, para os testes trocarem o
 * sorteio (`vi.spyOn(codigoDaTela, 'sortear')`) e conferirem o número repetido.
 */
export const codigoDaTela = {
  /** Seis algarismos, sorteados com o `randomInt` do `node:crypto`, com os zeros da esquerda. */
  sortear(aleatorio: (maximo: number) => number = randomInt): string {
    return String(aleatorio(10 ** ALGARISMOS_DO_CODIGO_DA_TELA)).padStart(ALGARISMOS_DO_CODIGO_DA_TELA, '0')
  },

  /**
   * O que o banco guarda do código: o HMAC-SHA256 com a chave do servidor, em hexadecimal (64 caracteres). O
   * `hashDoToken` não serve aqui: um SHA-256 de 6 números se desfaz testando o milhão de combinações, e sem a
   * chave, que não está no banco, testar não leva a nada.
   */
  hash(codigoDeAcesso: string): string {
    return createHmac('sha256', CHAVE).update(codigoDeAcesso).digest('hex')
  },
}
