import { autorDe } from '../../database/auditoria'
import { traduzirErroDoPrisma } from '../../database/erros'
import { AppError } from '../../shared/errors/app-error'
import type { UsuarioAutenticado } from '../../shared/security/acesso'
import { setoresRepository } from './setores.repository'
import {
  MENSAGEM_SETOR_NAO_ENCONTRADO,
  MENSAGEM_SLUG_REPETIDO,
  type DadosDaEdicaoDoSetor,
  type DadosDoNovoSetor,
  type Setor,
} from './setores.schemas'

/** A descrição vazia (ou só com espaços, que o schema já tirou) é gravada como `null`. */
function normalizarDescricao(descricao: string | null | undefined): string | null {
  return descricao || null
}

/** O slug é a única coluna única dos setores: o `P2002` só pode ser ele. */
function traduzirErroDeGravacao(erro: unknown): unknown {
  return traduzirErroDoPrisma(erro, {
    valorRepetido: AppError.conflito(MENSAGEM_SLUG_REPETIDO),
    naoEncontrado: AppError.naoEncontrado(MENSAGEM_SETOR_NAO_ENCONTRADO),
  })
}

// Quem chama a criação, a edição e a mudança de situação já passou pelo `authorize('setores:gerenciar')`: só o
// Super Admin. O `usuario` é quem está logado, o autor da linha da auditoria.

export const setoresService = {
  /**
   * Os setores que a pessoa enxerga, ativos e inativos: todos para Super Admin e Ouvidoria, só os seus para
   * Gestor e Visualizador. Quem cuida disso é a própria consulta, com os `setorIds` de quem está logado.
   */
  listar(usuario: UsuarioAutenticado): Promise<Setor[]> {
    return setoresRepository.listar(usuario.setorIds)
  },

  /** Cria o setor, já ativo, e registra na auditoria. Slug repetido dá 409. */
  async criar(
    usuario: UsuarioAutenticado,
    { nome, slug, descricao }: DadosDoNovoSetor,
    ip: string | null,
  ): Promise<Setor> {
    try {
      return await setoresRepository.criar(
        { nome, slug, descricao: normalizarDescricao(descricao) },
        autorDe(usuario, ip),
      )
    } catch (erro) {
      throw traduzirErroDeGravacao(erro)
    }
  },

  /**
   * Muda o nome, o slug ou a descrição, e registra o antes e o depois na auditoria. Setor inexistente dá 404, e
   * slug de outro setor, 409. A edição que não muda nada responde com o setor, sem gravar.
   */
  async editar(
    usuario: UsuarioAutenticado,
    id: number,
    { nome, slug, descricao }: DadosDaEdicaoDoSetor,
    ip: string | null,
  ): Promise<Setor> {
    let setor: Setor | null
    try {
      setor = await setoresRepository.editar(
        id,
        { nome, slug, ...(descricao !== undefined && { descricao: normalizarDescricao(descricao) }) },
        autorDe(usuario, ip),
      )
    } catch (erro) {
      throw traduzirErroDeGravacao(erro)
    }
    if (!setor) throw AppError.naoEncontrado(MENSAGEM_SETOR_NAO_ENCONTRADO)
    return setor
  },

  /**
   * Ativa ou desativa, e registra na auditoria. Nada é apagado: o setor inativo sai da pesquisa pública e
   * continua, com as respostas, nos indicadores e nas listas do painel. Setor inexistente dá 404.
   */
  async alterarStatus(
    usuario: UsuarioAutenticado,
    id: number,
    ativo: boolean,
    ip: string | null,
  ): Promise<void> {
    if (!(await setoresRepository.alterarStatus(id, ativo, autorDe(usuario, ip)))) {
      throw AppError.naoEncontrado(MENSAGEM_SETOR_NAO_ENCONTRADO)
    }
  },
}
