import { createHash, createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { codigoDaTela } from './codigo-da-tela'

describe('código da tela de TV', () => {
  it('tem 6 algarismos, com os zeros da esquerda', () => {
    expect(codigoDaTela.sortear(() => 0)).toBe('000000')
    expect(codigoDaTela.sortear(() => 42)).toBe('000042')
    expect(codigoDaTela.sortear(() => 999_999)).toBe('999999')
    for (let vez = 0; vez < 300; vez++) expect(codigoDaTela.sortear()).toMatch(/^\d{6}$/)
  })

  it('sorteia de 0 a 999999', () => {
    const maximos: number[] = []
    codigoDaTela.sortear((maximo) => {
      maximos.push(maximo)
      return 7
    })
    expect(maximos).toEqual([1_000_000])
  })

  it('vai para o banco em HMAC-SHA256 com a chave do servidor, e não no SHA-256 puro nem com o segredo do JWT', () => {
    const hash = codigoDaTela.hash('012345')

    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(codigoDaTela.hash('012345')).toBe(hash)
    expect(codigoDaTela.hash('012346')).not.toBe(hash)
    expect(hash).not.toBe(createHash('sha256').update('012345').digest('hex'))
    const comOSegredoDoJwt = createHmac('sha256', process.env.JWT_ACCESS_SECRET!)
      .update('012345')
      .digest('hex')
    expect(hash).not.toBe(comOSegredoDoJwt)
  })
})
