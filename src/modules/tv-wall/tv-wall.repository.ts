import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { prisma } from '../../database/prisma'
import type { Prisma } from '../../generated/prisma/client'
import { porNome } from '../../shared/rules/ordem-alfabetica'
import type { TelaTv } from './tv-wall.schemas'

// Linhas da auditoria: a criação, a mudança de situação e a exclusão de uma tela, que não é de um setor. O token
// nunca vai.
const ENTIDADE = 'tv_telas'

/**
 * Os campos da `TelaTv` do contrato. Os hashes do token e do código nunca saem daqui, nem na criação: do código,
 * só a validade.
 */
const CAMPOS = {
  id: true,
  nome: true,
  ativa: true,
  ultimoAcessoEm: true,
  codigoExpiraEm: true,
} satisfies Prisma.TvTelaSelect

type TelaGravada = Prisma.TvTelaGetPayload<{ select: typeof CAMPOS }>

/** A tela do contrato. A validade do código só aparece enquanto ele ainda pode ser usado, em `agora`. */
function paraContrato({ ultimoAcessoEm, codigoExpiraEm, ...tela }: TelaGravada, agora: Date): TelaTv {
  return {
    ...tela,
    ultimoAcessoEm: ultimoAcessoEm?.toISOString() ?? null,
    codigoExpiraEm: codigoExpiraEm && codigoExpiraEm > agora ? codigoExpiraEm.toISOString() : null,
  }
}

/** Um código de ativação, como o banco o guarda: o HMAC e a validade. */
export interface CodigoGravado {
  codigoHash: string
  codigoExpiraEm: Date
}

/** O que se grava numa tela nova: o token e o código já chegam em hash, e a tela nasce ativa. */
export interface NovaTela extends CodigoGravado {
  nome: string
  tokenHash: string
  criadoPorId: number
}

/** Por que um código não foi gravado. */
export type CodigoNaoGravado = 'inexistente' | 'desativada'

/**
 * Solta o número de um código vencido, de qualquer tela, para ele poder ser sorteado de novo: o índice único do
 * `codigo_hash` não sabe que o código venceu.
 */
async function soltarCodigoVencido(tx: Prisma.TransactionClient, codigoHash: string, agora: Date) {
  await tx.tvTela.updateMany({
    where: { codigoHash, codigoExpiraEm: { lte: agora } },
    data: { codigoHash: null, codigoExpiraEm: null },
  })
}

export const tvWallRepository = {
  /** Todas as telas, ativas e desativadas, em ordem alfabética. */
  async listar(agora: Date): Promise<TelaTv[]> {
    const telas = await prisma.tvTela.findMany({ select: CAMPOS })
    return telas.map((tela) => paraContrato(tela, agora)).sort(porNome)
  },

  /**
   * Cria a tela, já com o código, e registra na auditoria, com o nome e sem o token nem o código. Se o código
   * for o de outra tela que ainda vale, o índice único recusa (`P2002`) e nada é gravado.
   */
  criar(tela: NovaTela, agora: Date, autor: Autor): Promise<TelaTv> {
    return prisma.$transaction(async (tx) => {
      await soltarCodigoVencido(tx, tela.codigoHash, agora)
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
      return paraContrato(criada, agora)
    })
  },

  /**
   * Grava um código novo na tela ativa, no lugar do anterior, que deixa de valer, e registra na auditoria, sem o
   * código. A condição de a tela estar ativa vai no próprio `UPDATE`. Se o código for o de outra tela que ainda
   * vale, o índice único recusa (`P2002`) e nada é gravado.
   */
  gravarCodigo(
    id: number,
    codigo: CodigoGravado,
    agora: Date,
    autor: Autor,
  ): Promise<CodigoNaoGravado | null> {
    return prisma.$transaction(async (tx) => {
      await soltarCodigoVencido(tx, codigo.codigoHash, agora)
      const { count } = await tx.tvTela.updateMany({ where: { id, ativa: true }, data: codigo })
      if (count === 0) {
        return (await tx.tvTela.count({ where: { id } })) > 0 ? 'desativada' : 'inexistente'
      }
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'geracao_de_codigo_de_tela_de_tv',
          entidade: ENTIDADE,
          entidadeId: id,
          setores: [],
        }),
      })
      return null
    })
  },

  /**
   * Usa o código: a tela ativa com este código, ainda na validade, ganha o token novo, perde o código e fica com o
   * último acesso em `agora`, numa gravação só. Devolve o ID da tela, ou `null` se o código não vale. A condição
   * vai no próprio `UPDATE`: de dois usos ao mesmo tempo, o segundo espera o primeiro, não acha mais o código e
   * não grava nada.
   */
  async ativarPeloCodigo(codigoHash: string, tokenHash: string, agora: Date): Promise<number | null> {
    const tela = await prisma.tvTela.findUnique({ where: { codigoHash }, select: { id: true } })
    if (!tela) return null
    const { count } = await prisma.tvTela.updateMany({
      where: { id: tela.id, codigoHash, ativa: true, codigoExpiraEm: { gt: agora } },
      data: { tokenHash, codigoHash: null, codigoExpiraEm: null, ultimoAcessoEm: agora },
    })
    return count === 1 ? tela.id : null
  },

  /**
   * Ativa ou desativa e registra na auditoria. Devolve `false` se a tela não existir. A tela que já está na
   * situação pedida não é gravada nem vai para a auditoria: a condição vai no próprio `UPDATE`.
   */
  alterarStatus(id: number, ativa: boolean, autor: Autor): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      // Desativada, a tela perde o código pendente, que não volta quando ela é ativada de novo.
      const { count } = await tx.tvTela.updateMany({
        where: { id, ativa: !ativa },
        data: ativa ? { ativa } : { ativa, codigoHash: null, codigoExpiraEm: null },
      })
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
  buscarPeloToken(tokenHash: string) {
    return prisma.tvTela.findUnique({
      where: { tokenHash },
      select: { id: true, nome: true, ativa: true, ultimoAcessoEm: true },
    })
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
