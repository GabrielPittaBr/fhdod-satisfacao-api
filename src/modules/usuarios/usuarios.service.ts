import { autorDe } from '../../database/auditoria'
import { traduzirErroDoPrisma } from '../../database/erros'
import { AppError } from '../../shared/errors/app-error'
import type { UsuarioAutenticado } from '../../shared/security/acesso'
import { gerarConvite } from '../../shared/security/convite'
import { protegerContaDeDemonstracao } from '../../shared/security/demonstracao'
import { gerarHashDaSenha } from '../../shared/security/password'
import { gerarSenhaProvisoria } from '../../shared/security/senha-provisoria'
import { gerarTokenOpaco } from '../../shared/security/tokens'
import { usuariosRepository } from './usuarios.repository'
import {
  MENSAGEM_CONVITE_DE_CONTA_INATIVA,
  MENSAGEM_CONVITE_DE_QUEM_JA_TEM_SENHA,
  MENSAGEM_DESATIVAR_A_PROPRIA_CONTA,
  MENSAGEM_EMAIL_REPETIDO,
  MENSAGEM_MUDAR_O_PROPRIO_PERFIL,
  MENSAGEM_SETOR_INEXISTENTE,
  MENSAGEM_USUARIO_NAO_ENCONTRADO,
  type ConviteDaConta,
  type DadosDaEdicaoDoUsuario,
  type DadosDoNovoUsuario,
  type Usuario,
  type UsuarioCriado,
} from './usuarios.schemas'

async function buscarExistente(id: number): Promise<Usuario> {
  const usuario = await usuariosRepository.buscar(id)
  if (!usuario) throw AppError.naoEncontrado(MENSAGEM_USUARIO_NAO_ENCONTRADO)
  return usuario
}

/**
 * A conta que vai mudar. Com a entrada de demonstração ligada, as contas dela não mudam (409), para o botão de
 * cada perfil entrar sempre na mesma conta, com os mesmos setores.
 */
async function buscarParaMudar(id: number): Promise<Usuario> {
  const usuario = await buscarExistente(id)
  protegerContaDeDemonstracao(usuario.email)
  return usuario
}

/** O hash de um segredo que ninguém conhece: até a pessoa aceitar o convite, nenhuma senha entra na conta. */
function hashDeNinguem(): Promise<string> {
  return gerarHashDaSenha(gerarTokenOpaco())
}

/** O convite só cria a primeira senha de uma conta ativa: nas outras, 409 com o motivo. */
function exigirContaSemSenha({ ativo, trocarSenha }: Usuario): void {
  if (!trocarSenha) throw AppError.conflito(MENSAGEM_CONVITE_DE_QUEM_JA_TEM_SENHA)
  if (!ativo) throw AppError.conflito(MENSAGEM_CONVITE_DE_CONTA_INATIVA)
}

function mesmaLista(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((id, indice) => id === b[indice])
}

// Quem chama estas funções já passou pelo `authorize('usuarios:gerenciar')`: só o Super Admin. O `usuario` é
// quem está logado, e o `id`, a conta que muda. Um pedido que não muda nada responde como os outros, mas não
// grava nem vai para a auditoria.

export const usuariosService = {
  /** Todas as contas do painel, ativas e inativas, em ordem alfabética. */
  listar(): Promise<Usuario[]> {
    return usuariosRepository.listar()
  },

  /**
   * Cria a conta com um convite, cujo token e código só aparecem nesta resposta: o banco guarda os hashes. Até a
   * pessoa o aceitar e criar a senha, o login da conta é recusado como o de qualquer senha errada. E-mail repetido
   * dá 409.
   */
  async criar(
    usuario: UsuarioAutenticado,
    dados: DadosDoNovoUsuario,
    ip: string | null,
  ): Promise<UsuarioCriado> {
    const { convite, registro } = gerarConvite()
    try {
      const criado = await usuariosRepository.criar(
        dados,
        await hashDeNinguem(),
        registro,
        autorDe(usuario, ip),
      )
      return { usuario: criado, convite }
    } catch (erro) {
      // O e-mail é a única coluna única que a criação preenche: o `P2002` só pode ser ele.
      throw traduzirErroDoPrisma(erro, { valorRepetido: AppError.conflito(MENSAGEM_EMAIL_REPETIDO) })
    }
  },

  /**
   * Muda o nome, o perfil ou os dois; o e-mail não muda. A mudança vale na hora, porque o `authenticate` lê o
   * perfil do banco a cada requisição. Ninguém muda o próprio perfil: o Super Admin que se rebaixasse perderia o
   * acesso aos usuários, e o hospital poderia ficar sem nenhum.
   */
  async editar(
    usuario: UsuarioAutenticado,
    id: number,
    dados: DadosDaEdicaoDoUsuario,
    ip: string | null,
  ): Promise<Usuario> {
    const atual = await buscarParaMudar(id)
    const novo = { nome: dados.nome ?? atual.nome, perfil: dados.perfil ?? atual.perfil }
    if (id === usuario.id && novo.perfil !== atual.perfil) {
      throw AppError.conflito(MENSAGEM_MUDAR_O_PROPRIO_PERFIL)
    }
    if (novo.nome === atual.nome && novo.perfil === atual.perfil) return atual
    return usuariosRepository.editar(atual, novo, autorDe(usuario, ip))
  },

  /**
   * Troca os setores da pessoa pelos da lista, sem repetidos. Setor que não existe dá 400 em `setorIds`. O
   * escopo novo vale na hora, como o perfil.
   */
  async definirSetores(
    usuario: UsuarioAutenticado,
    id: number,
    setorIds: number[],
    ip: string | null,
  ): Promise<void> {
    const atual = await buscarParaMudar(id)
    const novos = [...new Set(setorIds)].sort((a, b) => a - b)
    if (!(await usuariosRepository.setoresExistem(novos))) {
      throw AppError.validacao([{ campo: 'setorIds', mensagem: MENSAGEM_SETOR_INEXISTENTE }])
    }
    if (mesmaLista(atual.setorIds, novos)) return
    await usuariosRepository.definirSetores(atual, novos, autorDe(usuario, ip))
  },

  /**
   * Ativa ou desativa. Desativar derruba na hora as sessões da pessoa, e ninguém desativa a própria conta: o
   * Super Admin ficaria de fora do painel.
   */
  async alterarStatus(
    usuario: UsuarioAutenticado,
    id: number,
    ativo: boolean,
    ip: string | null,
  ): Promise<void> {
    const atual = await buscarParaMudar(id)
    if (!ativo && id === usuario.id) throw AppError.conflito(MENSAGEM_DESATIVAR_A_PROPRIA_CONTA)
    if (atual.ativo === ativo) return
    await usuariosRepository.alterarStatus(atual, ativo, autorDe(usuario, ip))
  },

  /** Gera outra senha provisória, obriga a troca e derruba as sessões. Devolve a senha, que só aparece aqui. */
  async redefinirSenha(usuario: UsuarioAutenticado, id: number, ip: string | null): Promise<string> {
    const atual = await buscarParaMudar(id)
    const senhaProvisoria = gerarSenhaProvisoria()
    await usuariosRepository.redefinirSenha(
      atual,
      await gerarHashDaSenha(senhaProvisoria),
      autorDe(usuario, ip),
    )
    return senhaProvisoria
  },

  /**
   * Gera outro convite para quem ainda não criou a senha. O convite anterior e a senha provisória, se houver, deixam
   * de valer, e as sessões abertas caem. Devolve o token e o código, que só aparecem aqui.
   */
  async gerarConvite(usuario: UsuarioAutenticado, id: number, ip: string | null): Promise<ConviteDaConta> {
    exigirContaSemSenha(await buscarParaMudar(id))
    const { convite, registro } = gerarConvite()
    if (!(await usuariosRepository.gerarConvite(id, await hashDeNinguem(), registro, autorDe(usuario, ip)))) {
      // A pessoa aceitou o convite de antes, ou a conta foi desativada, depois da leitura.
      exigirContaSemSenha(await buscarExistente(id))
      throw AppError.conflito(MENSAGEM_CONVITE_DE_QUEM_JA_TEM_SENHA)
    }
    return { convite }
  },
}
