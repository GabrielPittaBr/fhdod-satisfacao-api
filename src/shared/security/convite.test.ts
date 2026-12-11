import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { situacaoDoConvite, TENTATIVAS_DO_CONVITE } from '../rules/convite'
import { gerarConvite } from './convite'

const sha256 = (texto: string) => createHash('sha256').update(texto).digest('hex')

describe('convite', () => {
  it('tem 32 bytes em hexadecimal, 6 algarismos (com os zeros da esquerda) e vale 72 horas', () => {
    const convites = Array.from({ length: 300 }, () => gerarConvite().convite)

    for (const { token, codigoDeAcesso, expiraEm } of convites) {
      expect(token).toMatch(/^[0-9a-f]{64}$/)
      expect(codigoDeAcesso).toMatch(/^\d{6}$/)
      expect(Math.abs(Date.parse(expiraEm) - Date.now() - 72 * 60 * 60 * 1000)).toBeLessThan(5_000)
    }
    expect(new Set(convites.map(({ token }) => token)).size).toBe(300)
  })

  it('vai para o banco só em hash, e o do código depende do token', () => {
    const { convite, registro } = gerarConvite()

    expect(registro.tokenHash).toBe(sha256(convite.token))
    expect(registro.codigoHash).toBe(sha256(`${convite.token}:${convite.codigoDeAcesso}`))
    expect(registro.codigoHash).not.toBe(sha256(convite.codigoDeAcesso))
  })

  it('a situação: pendente, vencido no instante da validade e bloqueado, também depois de vencer', () => {
    const [futuro, passado] = [new Date(Date.now() + 60_000), new Date(Date.now() - 1)]

    expect(situacaoDoConvite({ tentativas: TENTATIVAS_DO_CONVITE - 1, expiraEm: futuro })).toBe('PENDENTE')
    expect(situacaoDoConvite({ tentativas: 0, expiraEm: passado })).toBe('VENCIDO')
    expect(situacaoDoConvite({ tentativas: 0, expiraEm: new Date() })).toBe('VENCIDO')
    expect(situacaoDoConvite({ tentativas: TENTATIVAS_DO_CONVITE, expiraEm: futuro })).toBe('BLOQUEADO')
    expect(situacaoDoConvite({ tentativas: TENTATIVAS_DO_CONVITE, expiraEm: passado })).toBe('BLOQUEADO')
  })
})
