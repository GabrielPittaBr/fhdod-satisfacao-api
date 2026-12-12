import { randomUUID } from 'node:crypto'
import { env } from '../../config/env'
import { autorDe } from '../../database/auditoria'
import {
  CONTAS_DE_DEMONSTRACAO,
  ehContaDeDemonstracao,
  MENSAGEM_SEM_CONTA_DE_DEMONSTRACAO,
} from '../../shared/constants/demonstracao'
import { enxergaTodosOsSetores, PERFIS, type Perfil } from '../../shared/constants/perfis'
import { permissoesDoPerfil } from '../../shared/constants/permissoes'
import { AppError } from '../../shared/errors/app-error'
import { porNome } from '../../shared/rules/ordem-alfabetica'
import type { UsuarioAutenticado } from '../../shared/security/acesso'
import { hashDoCodigo } from '../../shared/security/convite'
import {
  demonstracaoLigada,
  exigirDemonstracaoLigada,
  protegerContaDeDemonstracao,
} from '../../shared/security/demonstracao'
import { gerarHashDaSenha, senhaConfere } from '../../shared/security/password'
import {
  emitirTokenDeAcesso,
  gerarTokenOpaco,
  hashDoToken,
  lerTokenDeAcesso,
} from '../../shared/security/tokens'
import {
  authRepository,
  type ConferenciaDoConvite,
  type HashesDoConvite,
  type NovoRefresh,
} from './auth.repository'
import {
  MENSAGEM_CONVITE_NAO_VALE,
  MENSAGEM_LOGIN_INVALIDO,
  MENSAGEM_SENHA_ATUAL_ERRADA,
  MENSAGEM_SENHA_ATUAL_FALTANDO,
  MENSAGEM_SENHA_IGUAL_A_ATUAL,
  MENSAGEM_SENHA_IGUAL_A_PROVISORIA,
  mensagemDoCodigoErrado,
  VALIDADE_DA_SESSAO_PROVISORIA_MS,
  type ContaDeDemonstracao,
  type ConviteConferido,
  type CredenciaisDoConvite,
  type DadosDaTrocaDeSenha,
  type DadosDeLogin,
  type DadosDoAceiteDoConvite,
  type Sessao,
} from './auth.schemas'

const UM_DIA_MS = 24 * 60 * 60 * 1000

/** Refresh token que vai para o cookie; o banco guarda só o hash dele. */
export interface RefreshEmitido {
  token: string
  expiraEm: Date
}

/** O que o login e o refresh devolvem: o token de acesso, para o corpo, e o refresh, para o cookie. */
export interface Credenciais {
  tokenAcesso: string
  refresh: RefreshEmitido
}

/**
 * Um refresh novo. Vence nos dias do `REFRESH_TOKEN_TTL_DAYS`, a não ser que o chamador dê outro prazo: o da
 * sessão aberta com a senha provisória.
 */
function novoRefresh(expiraEm = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * UM_DIA_MS)): {
  emitido: RefreshEmitido
  registro: Omit<NovoRefresh, 'usuarioId'>
} {
  const token = gerarTokenOpaco()
  return { emitido: { token, expiraEm }, registro: { tokenHash: hashDoToken(token), expiraEm } }
}

function hashesDoConvite({ token, codigoDeAcesso }: CredenciaisDoConvite): HashesDoConvite {
  return { tokenHash: hashDoToken(token), codigoHash: hashDoCodigo(token, codigoDeAcesso) }
}

/**
 * O convite conferido, ou o erro para quem está na tela. O convite que não vale mais dá sempre o mesmo 404, qualquer
 * que seja o motivo.
 */
function conviteCerto(conferencia: ConferenciaDoConvite) {
  switch (conferencia.resultado) {
    case 'CERTO':
      return conferencia.convite
    case 'CODIGO_ERRADO':
      throw AppError.validacao([
        { campo: 'codigoDeAcesso', mensagem: mensagemDoCodigoErrado(conferencia.restantes) },
      ])
    case 'NAO_VALE':
      throw AppError.naoEncontrado(MENSAGEM_CONVITE_NAO_VALE)
  }
}

let hashFicticio: Promise<string> | undefined

/**
 * Hash de uma senha que ninguém tem. O login confere a senha contra ele quando o e-mail não existe, para a
 * resposta levar o mesmo tempo e não revelar quais e-mails têm conta.
 */
function hashParaEmailInexistente(): Promise<string> {
  hashFicticio ??= gerarHashDaSenha(randomUUID())
  return hashFicticio
}

/** O que o login lê da conta para abrir a sessão. */
type ContaDoLogin = NonNullable<Awaited<ReturnType<typeof authRepository.buscarParaLogin>>>

/** Abre a sessão de quem entrou: o refresh, o último login e a linha da auditoria, e o token de acesso. */
async function abrirSessao(usuario: ContaDoLogin, ip: string | null): Promise<Credenciais> {
  // Com a senha provisória, a sessão só serve para criar a senha, e dura pouco.
  const { emitido, registro } = novoRefresh(
    usuario.trocarSenha ? new Date(Date.now() + VALIDADE_DA_SESSAO_PROVISORIA_MS) : undefined,
  )
  const setores = enxergaTodosOsSetores(usuario.perfil) ? [] : usuario.setores.map(({ setorId }) => setorId)
  await authRepository.registrarLogin(
    { usuarioId: usuario.id, ...registro },
    { usuarioId: usuario.id, ip, setores },
  )
  return { tokenAcesso: await emitirTokenDeAcesso(usuario.id), refresh: emitido }
}

export const authService = {
  /** Confere e-mail e senha e abre uma sessão. E-mail ou senha errados, ou usuário inativo, dão o mesmo 401. */
  async entrar({ email, senha }: DadosDeLogin, ip: string | null): Promise<Credenciais> {
    const usuario = await authRepository.buscarParaLogin(email.toLowerCase())
    const confere = await senhaConfere(usuario?.senhaHash ?? (await hashParaEmailInexistente()), senha)
    if (!usuario || !usuario.ativo || !confere) throw AppError.naoAutenticado(MENSAGEM_LOGIN_INVALIDO)
    return abrirSessao(usuario, ip)
  },

  /**
   * As contas da entrada de demonstração, na ordem dos perfis: só as que existem, estão ativas, têm o perfil do
   * botão e já trocaram a senha provisória. Com a entrada desligada, 404.
   */
  async contasDeDemonstracao(): Promise<ContaDeDemonstracao[]> {
    exigirDemonstracaoLigada()
    const contas = await authRepository.buscarContasDeDemonstracao(Object.values(CONTAS_DE_DEMONSTRACAO))
    return PERFIS.flatMap((perfil) => {
      const conta = contas.find(({ email }) => email === CONTAS_DE_DEMONSTRACAO[perfil])
      if (!conta || !conta.ativo || conta.perfil !== perfil || conta.trocarSenha) return []
      const setores = conta.setores.map(({ setor }) => setor).sort(porNome)
      return [{ perfil, nome: conta.nome, email: conta.email, setores }]
    })
  },

  /**
   * Entra na conta de demonstração do perfil, sem a senha, e abre a sessão como o login: o mesmo refresh no
   * cookie e a mesma linha `login` na auditoria. Com a entrada desligada, 404; sem a conta disponível (ela não
   * existe, foi desativada ou mudou de perfil), 404 também.
   */
  async entrarNaDemonstracao(perfil: Perfil, ip: string | null): Promise<Credenciais> {
    exigirDemonstracaoLigada()
    const usuario = await authRepository.buscarParaLogin(CONTAS_DE_DEMONSTRACAO[perfil])
    if (!usuario || !usuario.ativo || usuario.perfil !== perfil || usuario.trocarSenha) {
      throw AppError.naoEncontrado(MENSAGEM_SEM_CONTA_DE_DEMONSTRACAO)
    }
    return abrirSessao(usuario, ip)
  },

  /**
   * Troca o refresh por um novo e emite outro token de acesso. Refresh desconhecido, vencido, revogado (já
   * usado) ou de usuário inativo dá 401. Enquanto a conta está com a senha provisória, o refresh novo vence
   * junto com o antigo: a renovação não estica a sessão provisória.
   */
  async renovar(refreshToken: string | undefined): Promise<Credenciais> {
    const atual = refreshToken ? await authRepository.buscarRefresh(hashDoToken(refreshToken)) : null
    if (!atual || atual.revogadoEm || atual.expiraEm <= new Date() || !atual.usuario.ativo) {
      throw AppError.naoAutenticado()
    }

    const { usuarioId } = atual
    const { emitido, registro } = novoRefresh(atual.usuario.trocarSenha ? atual.expiraEm : undefined)
    if (!(await authRepository.trocarRefresh(atual.id, { usuarioId, ...registro }))) {
      throw AppError.naoAutenticado()
    }
    return { tokenAcesso: await emitirTokenDeAcesso(usuarioId), refresh: emitido }
  },

  /**
   * Encerra todas as sessões de quem sai. A pessoa é a do token de acesso ou, se ele já venceu, a do refresh
   * do cookie, que o navegador envia ao /auth/logout. Sem nenhum dos dois válido, não há o que revogar.
   *
   * Com a entrada de demonstração ligada, a conta de demonstração encerra só a sessão do cookie: a mesma conta
   * está aberta para todos que testam o perfil, e um não derruba os outros ao sair.
   */
  async sair({ tokenAcesso, refreshToken }: { tokenAcesso?: string; refreshToken?: string }): Promise<void> {
    let usuarioId = tokenAcesso ? await lerTokenDeAcesso(tokenAcesso) : null
    if (usuarioId === null && refreshToken) {
      const refresh = await authRepository.buscarRefresh(hashDoToken(refreshToken))
      if (refresh && !refresh.revogadoEm && refresh.expiraEm > new Date()) usuarioId = refresh.usuarioId
    }
    if (usuarioId === null) return
    if (demonstracaoLigada() && ehContaDeDemonstracao((await authRepository.buscarEmail(usuarioId)) ?? '')) {
      if (refreshToken) await authRepository.revogarSessao(hashDoToken(refreshToken))
      return
    }
    await authRepository.revogarSessoes(usuarioId)
  },

  /** Revoga todas as sessões da pessoa: logout, troca de senha e, no ticket 09, desativação. */
  encerrarSessoes(usuarioId: number): Promise<void> {
    return authRepository.revogarSessoes(usuarioId)
  },

  /**
   * Quem é o dono do token de acesso, com o perfil, as permissões e os setores lidos agora do banco. Sem
   * token, com token vencido ou adulterado, ou com o usuário inativo, dá 401.
   */
  async autenticar(tokenAcesso: string | undefined): Promise<UsuarioAutenticado> {
    const usuarioId = tokenAcesso ? await lerTokenDeAcesso(tokenAcesso) : null
    const usuario = usuarioId === null ? null : await authRepository.buscarParaAutenticar(usuarioId)
    if (!usuario?.ativo) throw AppError.naoAutenticado()

    const { id, nome, email, perfil, trocarSenha, setores } = usuario
    return {
      id,
      nome,
      email,
      perfil,
      trocarSenha,
      permissoes: permissoesDoPerfil(perfil),
      setorIds: enxergaTodosOsSetores(perfil) ? null : setores.map(({ setorId }) => setorId),
    }
  },

  /** O /auth/me: usuário, permissões e setores, no formato `Sessao` que o front já usa. */
  async sessao(usuario: UsuarioAutenticado): Promise<Sessao> {
    const { id, nome, email, perfil, trocarSenha, permissoes, setorIds } = usuario
    return {
      usuario: { id, nome, email, perfil, trocarSenha },
      permissoes: [...permissoes],
      setores: setorIds === null ? [] : await authRepository.buscarSetores(setorIds),
      todosSetores: setorIds === null,
    }
  },

  /**
   * Troca a própria senha. A senha atual é conferida quando vem, e só pode faltar enquanto a conta está com a
   * senha provisória: a pessoa acabou de digitá-la no login, e a sessão dela dura 30 minutos. A nova senha é
   * conferida contra a gravada, porque o front não tem mais a provisória para comparar. Desliga a obrigação de
   * trocar e encerra todas as sessões, mas abre uma nova, normal, para quem trocou continuar logado: o refresh
   * devolvido vai para o cookie. Com a entrada de demonstração ligada, a conta de demonstração não troca a senha
   * (409). Se a senha provisória já deu lugar a um convite, o token de acesso que sobrou dela não cria a senha nem
   * troca a que a pessoa criou pelo convite (401).
   */
  async trocarSenha(
    usuario: UsuarioAutenticado,
    { senhaAtual, novaSenha }: DadosDaTrocaDeSenha,
    ip: string | null,
  ): Promise<RefreshEmitido> {
    protegerContaDeDemonstracao(usuario.email)
    if (senhaAtual === undefined && !usuario.trocarSenha) {
      throw AppError.validacao([{ campo: 'senhaAtual', mensagem: MENSAGEM_SENHA_ATUAL_FALTANDO }])
    }
    const senhaHash = await authRepository.buscarSenhaHash(usuario.id)
    if (!senhaHash || (senhaAtual !== undefined && !(await senhaConfere(senhaHash, senhaAtual)))) {
      throw AppError.validacao([{ campo: 'senhaAtual', mensagem: MENSAGEM_SENHA_ATUAL_ERRADA }])
    }
    if (await senhaConfere(senhaHash, novaSenha)) {
      const mensagem = usuario.trocarSenha ? MENSAGEM_SENHA_IGUAL_A_PROVISORIA : MENSAGEM_SENHA_IGUAL_A_ATUAL
      throw AppError.validacao([{ campo: 'novaSenha', mensagem }])
    }

    const { emitido, registro } = novoRefresh()
    const trocou = await authRepository.trocarSenha(
      await gerarHashDaSenha(novaSenha),
      usuario.trocarSenha,
      { usuarioId: usuario.id, ...registro },
      autorDe(usuario, ip),
      { semSenhaAtual: senhaAtual === undefined },
    )
    if (!trocou) throw AppError.naoAutenticado()
    return emitido
  },

  /**
   * Confere o token do link e o código e diz de quem é o convite, sem gastá-lo. Com o código errado, conta a
   * tentativa e responde 400 em `codigoDeAcesso`, com as que restam.
   */
  async conferirConvite(credenciais: CredenciaisDoConvite): Promise<ConviteConferido> {
    const { usuario, expiraEm } = conviteCerto(
      await authRepository.conferirConvite(hashesDoConvite(credenciais)),
    )
    return { nome: usuario.nome, email: usuario.email, expiraEm: expiraEm.toISOString() }
  },

  /**
   * Cria a primeira senha da pessoa e abre a sessão, como o login. Confere o convite de novo, como o
   * `conferirConvite`, e o gasta: o mesmo link não serve outra vez.
   */
  async aceitarConvite(
    { novaSenha, ...credenciais }: DadosDoAceiteDoConvite,
    ip: string | null,
  ): Promise<Credenciais> {
    const { emitido, registro } = novoRefresh()
    const { usuarioId } = conviteCerto(
      await authRepository.aceitarConvite(hashesDoConvite(credenciais), {
        // Calculado antes da transação, para não segurar a conta travada.
        senhaHash: await gerarHashDaSenha(novaSenha),
        refresh: registro,
        ip,
      }),
    )
    return { tokenAcesso: await emitirTokenDeAcesso(usuarioId), refresh: emitido }
  },
}
