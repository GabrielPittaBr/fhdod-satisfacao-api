import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { prisma } from '../../database/prisma'
import type { Prisma } from '../../generated/prisma/client'
import { porNome } from '../../shared/rules/ordem-alfabetica'
import type { TelaTv } from './tv-wall.schemas'

// Linhas da auditoria: a criação, a mudança de situação e a exclusão de uma tela, que não é de um setor. O token
// nunca vai.
const ENTIDADE = 'tv_telas'

/** Os campos da `TelaTv` do contrato. O hash do token nunca sai daqui, nem na criação. */
const CAMPOS = { id: true, nome: true, ativa: true, ultimoAcessoEm: true } satisfies Prisma.TvTelaSelect

type TelaGravada = Prisma.TvTelaGetPayload<{ select: typeof CAMPOS }>

function paraContrato({ ultimoAcessoEm, ...tela }: TelaGravada): TelaTv {
  return { ...tela, ultimoAcessoEm: ultimoAcessoEm?.toISOString() ?? null }
}

/** O que se grava numa tela nova: o token já chega em hash, e a tela nasce ativa. */
export interface NovaTela {
  nome: string
  tokenHash: string
  criadoPorId: number
}

export const tvWallRepository = {
  /** Todas as telas, ativas e desativadas, em ordem alfabética. */
  async listar(): Promise<TelaTv[]> {
    const telas = await prisma.tvTela.findMany({ select: CAMPOS })
    return telas.map(paraContrato).sort(porNome)
  },

  /** Cria a tela e registra na auditoria, com o nome e sem o token. */
  criar(tela: NovaTela, autor: Autor): Promise<TelaTv> {
    return prisma.$transaction(async (tx) => {
      const criada = await tx.tvTela.create({ data: tela, select: CAMPOS })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'criacao_de_tela_de_tv',
          entidade: ENTIDADE,
          entidadeId: criada.id,
          setores: [],
          dados: { nome: tela.nome },
        }),
      })
      return paraContrato(criada)
    })
  },

  /**
   * Ativa ou desativa e registra na auditoria. Devolve `false` se a tela não existir. A tela que já está na
   * situação pedida não é gravada nem vai para a auditoria: a condição vai no próprio `UPDATE`.
   */
  alterarStatus(id: number, ativa: boolean, autor: Autor): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const { count } = await tx.tvTela.updateMany({ where: { id, ativa: !ativa }, data: { ativa } })
      if (count === 0) return (await tx.tvTela.count({ where: { id } })) > 0
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'alteracao_de_status_de_tela_de_tv',
          entidade: ENTIDADE,
          entidadeId: id,
          setores: [],
          dados: { ativa },
        }),
      })
      return true
    })
  },

  /**
   * Apaga a tela de verdade e registra na auditoria, que guarda o que a tela era: a linha dela deixa de existir.
   * Devolve `false` se a tela não existir. Duas exclusões da mesma tela ao mesmo tempo: a segunda espera a
   * primeira no `DELETE`, não acha mais a tela e não grava nada.
   */
  excluir(id: number, autor: Autor): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const tela = await tx.tvTela.findUnique({
        where: { id },
        select: { nome: true, ativa: true, criadoEm: true, ultimoAcessoEm: true },
      })
      if (!tela) return false
      const { count } = await tx.tvTela.deleteMany({ where: { id } })
      if (count === 0) return false
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'exclusao_de_tela_de_tv',
          entidade: ENTIDADE,
          entidadeId: id,
          setores: [],
          dados: {
            nome: tela.nome,
            ativa: tela.ativa,
            criadoEm: tela.criadoEm.toISOString(),
            ultimoAcessoEm: tela.ultimoAcessoEm?.toISOString() ?? null,
          },
        }),
      })
      return true
    })
  },

  /** A tela do token, pelo hash, com o que a autenticação confere; `null` se nenhuma tela tiver este token. */
  buscarPeloToken(tokenHash: string): Promise<TelaGravada | null> {
    return prisma.tvTela.findUnique({ where: { tokenHash }, select: CAMPOS })
  },

  /**
   * Grava o acesso da tela em `agora`, se ela nunca foi aberta ou se o último acesso foi até `ultimoAte`. A
   * condição vai no próprio `UPDATE`: duas TVs com o mesmo link, ao mesmo tempo, gravam uma vez só. Entra por SQL
   * para não mexer no `atualizado_em`, que marca a última mudança no cadastro, e não o acesso, como no último
   * login.
   */
  async registrarAcesso(id: number, agora: Date, ultimoAte: Date): Promise<void> {
    await prisma.$executeRaw`
      UPDATE tv_telas
      SET ultimo_acesso_em = ${agora}
      WHERE id = ${id} AND (ultimo_acesso_em IS NULL OR ultimo_acesso_em <= ${ultimoAte})`
  },
}
