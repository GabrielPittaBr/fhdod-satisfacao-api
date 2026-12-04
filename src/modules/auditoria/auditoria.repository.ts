import { inicioDoDia } from '../../database/filtros-do-painel'
import { prisma } from '../../database/prisma'
import { Prisma } from '../../generated/prisma/client'
import type { Perfil } from '../../shared/constants/perfis'
import { paginar } from '../../shared/http/pagination'
import type { FiltrosDaAuditoria } from './auditoria.schemas'

// A consulta do registro de ações. O escopo de quem pede entra no próprio SQL, como nas listas do painel: o Gestor
// só recebe as ações das pessoas dos seus setores, sem setor de fora deles. Tudo entra como parâmetro do
// `$queryRaw`, nunca como texto concatenado. Esta consulta só lê: nenhuma rota edita ou apaga uma linha.

/** Uma linha da auditoria como a consulta a lê, ainda com os IDs. */
export interface LinhaGravada {
  id: number
  usuarioId: number | null
  acao: string
  entidade: string
  entidadeId: string | null
  dados: Prisma.JsonValue
  setoresDaAcao: number[]
  ip: string | null
  criadoEm: Date
}

/**
 * O escopo de quem pede, com a tabela `auditoria` no apelido `a`. Com `null`, todas as linhas. Com a lista dos
 * setores do Gestor, as ações de quem tinha um desses setores no momento da ação (`setores_do_autor &&`) e que só
 * envolvem setores dele (`setores_da_acao <@`; a ação sem setor, como o login, passa). Com a lista vazia, nada.
 */
function condicoesDoEscopo(setorIds: readonly number[] | null): Prisma.Sql[] {
  if (setorIds === null) return []
  const setores = [...setorIds]
  return [
    Prisma.sql`a.setores_do_autor && ${setores}::int[]`,
    Prisma.sql`a.setores_da_acao <@ ${setores}::int[]`,
  ]
}

function juntar(condicoes: Prisma.Sql[]): Prisma.Sql {
  return condicoes.length > 0 ? Prisma.join(condicoes, ' AND ') : Prisma.sql`TRUE`
}

/** As condições do `WHERE` para os filtros e o escopo. O período compara o instante com os dias de Brasília. */
function condicoes(filtros: FiltrosDaAuditoria, setorIds: readonly number[] | null): Prisma.Sql {
  const lista = condicoesDoEscopo(setorIds)
  if (filtros.setorId !== undefined) lista.push(Prisma.sql`a.setores_da_acao @> ${[filtros.setorId]}::int[]`)
  if (filtros.usuarioId !== undefined) lista.push(Prisma.sql`a.usuario_id = ${filtros.usuarioId}`)
  if (filtros.acao !== undefined) lista.push(Prisma.sql`a.acao = ${filtros.acao}`)
  if (filtros.inicio !== undefined) lista.push(Prisma.sql`a.criado_em >= ${inicioDoDia(filtros.inicio)}`)
  if (filtros.fim !== undefined) lista.push(Prisma.sql`a.criado_em < ${inicioDoDia(filtros.fim, 1)}`)
  return juntar(lista)
}

/** O ID e o nome de cada registro pedido, sem ordem. */
type Nomeados = { id: number; nome: string }[]

export const auditoriaRepository = {
  /**
   * As ações dos filtros e do escopo, da mais recente para a mais antiga (no mesmo instante, o ID maior primeiro),
   * na página pedida, e o total de todas as páginas, numa transação só.
   */
  async listar(
    filtros: FiltrosDaAuditoria,
    setorIds: readonly number[] | null,
  ): Promise<{ linhas: LinhaGravada[]; total: number }> {
    const { skip, take } = paginar(filtros)
    const where = condicoes(filtros, setorIds)
    const [linhas, [contagem]] = await prisma.$transaction([
      prisma.$queryRaw<LinhaGravada[]>`
        SELECT a.id, a.usuario_id AS "usuarioId", a.acao, a.entidade, a.entidade_id AS "entidadeId", a.dados,
               a.setores_da_acao AS "setoresDaAcao", host(a.ip) AS ip, a.criado_em AS "criadoEm"
        FROM auditoria a
        WHERE ${where}
        ORDER BY a.criado_em DESC, a.id DESC
        LIMIT ${take} OFFSET ${skip}`,
      prisma.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS total
        FROM auditoria a
        WHERE ${where}`,
    ])
    return { linhas, total: contagem?.total ?? 0 }
  },

  /** Quem aparece como autor nas ações do escopo, sem ordem. */
  pessoas(setorIds: readonly number[] | null): Promise<Nomeados> {
    return prisma.$queryRaw<Nomeados>`
      SELECT u.id, u.nome
      FROM usuarios u
      WHERE EXISTS (
        SELECT 1 FROM auditoria a WHERE a.usuario_id = u.id AND ${juntar(condicoesDoEscopo(setorIds))}
      )`
  },

  usuarios(ids: readonly number[]): Promise<{ id: number; nome: string; perfil: Perfil }[]> {
    return prisma.usuario.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, nome: true, perfil: true },
    })
  },

  setores(ids: readonly number[]): Promise<Nomeados> {
    return prisma.setor.findMany({ where: { id: { in: [...ids] } }, select: { id: true, nome: true } })
  },

  categorias(ids: readonly number[]): Promise<Nomeados> {
    return prisma.categoria.findMany({ where: { id: { in: [...ids] } }, select: { id: true, nome: true } })
  },

  /** O texto de hoje de cada pergunta, como o nome dela. */
  async perguntas(ids: readonly number[]): Promise<Nomeados> {
    const perguntas = await prisma.pergunta.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, texto: true },
    })
    return perguntas.map(({ id, texto }) => ({ id, nome: texto }))
  },

  turnos(ids: readonly number[]): Promise<Nomeados> {
    return prisma.turno.findMany({ where: { id: { in: [...ids] } }, select: { id: true, nome: true } })
  },

  /**
   * O nome de cada tela. A tela excluída saiu do banco (é a única coisa que sai): ela fica com o nome gravado na
   * linha da exclusão, e todas as linhas dela continuam com nome. A segunda consulta só roda se faltar alguma.
   */
  async telas(ids: readonly number[]): Promise<Nomeados> {
    const telas = await prisma.tvTela.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, nome: true },
    })
    const encontradas = new Set(telas.map(({ id }) => id))
    const excluidas = ids.filter((id) => !encontradas.has(id)).map(String)
    if (excluidas.length === 0) return telas

    const exclusoes = await prisma.auditoria.findMany({
      where: { acao: 'exclusao_de_tela_de_tv', entidade: 'tv_telas', entidadeId: { in: excluidas } },
      select: { entidadeId: true, dados: true },
    })
    return [
      ...telas,
      ...exclusoes.flatMap(({ entidadeId, dados }) => {
        const nome = dados !== null && typeof dados === 'object' && !Array.isArray(dados) ? dados.nome : null
        return typeof nome === 'string' ? [{ id: Number(entidadeId), nome }] : []
      }),
    ]
  },
}
