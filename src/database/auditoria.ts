import type { Prisma } from '../generated/prisma/client'
import type { AcaoDaAuditoria } from '../shared/constants/acoes-da-auditoria'
import type { UsuarioAutenticado } from '../shared/security/acesso'

/** Quem fez uma ação no painel e de onde: a linha da auditoria grava o usuário logado e o IP da requisição. */
export interface Autor {
  usuarioId: number
  /** O de `ipDaRequisicao(req)`: `null` quando o valor não é um IP. */
  ip: string | null
  /**
   * Os setores ligados à pessoa no momento da ação: os `setorIds` de quem está logado, vazios para quem enxerga
   * todos (Super Admin e Ouvidoria). A linha guarda esse retrato, para o registro não mudar quando a pessoa
   * troca de setor: o Gestor vê o que ela fez enquanto estava num setor dele.
   */
  setores: readonly number[]
}

/** O autor de uma ação feita por quem está logado. */
export function autorDe(usuario: UsuarioAutenticado, ip: string | null): Autor {
  return { usuarioId: usuario.id, ip, setores: usuario.setorIds ?? [] }
}

/** O que aconteceu, com qual linha de qual tabela e em quais setores. */
export interface AcaoAuditada {
  /** Em snake_case, como `criacao_de_pergunta`: uma das `ACOES_DA_AUDITORIA`. */
  acao: AcaoDaAuditoria
  /** A tabela, como `perguntas`. */
  entidade: string
  /** O ID da linha, ou `null` quando a ação mexe em várias, como uma nova ordem das perguntas. */
  entidadeId: number | null
  /**
   * Os setores que a ação envolve, como o da pergunta editada ou os que um arquivo exportado cobriu. A ação sem
   * setor, como o login, fica com a lista vazia. O Gestor só vê a ação com todos estes setores entre os seus.
   */
  setores: readonly number[]
  /** O que mudou. Nenhuma senha nem token vai aqui. Sem nada a dizer, como numa senha redefinida, fica nulo. */
  dados?: Prisma.InputJsonObject
}

/** A lista sem repetidos, em ordem de ID. */
function ordenados(setores: readonly number[]): number[] {
  return [...new Set(setores)].sort((a, b) => a - b)
}

/**
 * Uma linha da auditoria, para gravar na mesma transação da mudança: se a mudança falha, a linha não fica, e
 * o contrário também.
 *
 * ```ts
 * tx.auditoria.create({ data: linhaDeAuditoria(autor, { acao, entidade, entidadeId, setores, dados }) })
 * ```
 */
export function linhaDeAuditoria(
  { usuarioId, ip, setores: setoresDoAutor }: Autor,
  { acao, entidade, entidadeId, setores, dados }: AcaoAuditada,
): Prisma.AuditoriaUncheckedCreateInput {
  return {
    usuarioId,
    acao,
    entidade,
    entidadeId: entidadeId === null ? null : String(entidadeId),
    dados,
    setoresDaAcao: ordenados(setores),
    setoresDoAutor: ordenados(setoresDoAutor),
    ip,
  }
}
