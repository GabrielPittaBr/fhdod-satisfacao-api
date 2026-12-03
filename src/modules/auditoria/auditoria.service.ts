import { criarMeta, type Meta } from '../../shared/http/pagination'
import { porNome } from '../../shared/rules/ordem-alfabetica'
import type { UsuarioAutenticado } from '../../shared/security/acesso'
import { montarAcao, referenciasDasLinhas, type Nomes, type Referencias } from './auditoria.leitura'
import { auditoriaRepository } from './auditoria.repository'
import type { AcaoRegistrada, FiltrosDaAuditoria, PessoaDaAuditoria } from './auditoria.schemas'

/** O IP de quem usa o painel é dado pessoal: fica só com o Super Admin, que cuida da segurança. */
function veOIp(usuario: UsuarioAutenticado): boolean {
  return usuario.perfil === 'SUPER_ADMIN'
}

function emMapa(registros: readonly { id: number; nome: string }[]): Map<number, string> {
  return new Map(registros.map(({ id, nome }) => [id, nome]))
}

/** Os nomes de hoje de tudo o que as linhas citam, com uma consulta por tipo de registro. */
async function buscarNomes(referencias: Referencias): Promise<Nomes> {
  const ids = (conjunto: Set<number>) => [...conjunto]
  const [usuarios, setores, categorias, perguntas, turnos, telas] = await Promise.all([
    auditoriaRepository.usuarios(ids(referencias.usuarios)),
    auditoriaRepository.setores(ids(referencias.setores)),
    auditoriaRepository.categorias(ids(referencias.categorias)),
    auditoriaRepository.perguntas(ids(referencias.perguntas)),
    auditoriaRepository.turnos(ids(referencias.turnos)),
    auditoriaRepository.telas(ids(referencias.telas)),
  ])
  return {
    usuarios: new Map(usuarios.map(({ id, nome, perfil }) => [id, { nome, perfil }])),
    setores: emMapa(setores),
    categorias: emMapa(categorias),
    perguntas: emMapa(perguntas),
    turnos: emMapa(turnos),
    telas: emMapa(telas),
  }
}

// Quem chama já passou pelo `authorize('auditoria:ver')` (Super Admin e Gestor) e, com o `?setorId=`, pelo
// `setorScope`. O escopo vem dos `setorIds` de quem está logado: `null` vê tudo; o Gestor, as ações das pessoas
// dos seus setores sem setor de fora, e o Gestor sem setor, nada. Ler o registro não grava linha nova.

export const auditoriaService = {
  /** As ações da página, da mais recente para a mais antiga, com os nomes resolvidos e o total de todas as páginas. */
  async listar(
    usuario: UsuarioAutenticado,
    filtros: FiltrosDaAuditoria,
  ): Promise<{ acoes: AcaoRegistrada[]; meta: Meta }> {
    const { linhas, total } = await auditoriaRepository.listar(filtros, usuario.setorIds)
    const nomes = await buscarNomes(referenciasDasLinhas(linhas))
    const comIp = veOIp(usuario)
    return {
      acoes: linhas.map((linha) => montarAcao(linha, nomes, { comIp })),
      meta: criarMeta(filtros, total),
    }
  },

  /** Quem aparece como autor nas ações que a pessoa pode ver, em ordem alfabética, para o filtro "Quem fez". */
  async pessoas(usuario: UsuarioAutenticado): Promise<PessoaDaAuditoria[]> {
    const pessoas = await auditoriaRepository.pessoas(usuario.setorIds)
    return pessoas.sort(porNome)
  },
}
