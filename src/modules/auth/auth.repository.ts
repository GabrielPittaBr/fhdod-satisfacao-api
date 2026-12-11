import { timingSafeEqual } from 'node:crypto'
import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { prisma } from '../../database/prisma'
import type { Prisma } from '../../generated/prisma/client'
import { enxergaTodosOsSetores } from '../../shared/constants/perfis'
import { situacaoDoConvite, TENTATIVAS_DO_CONVITE } from '../../shared/rules/convite'

/** Um refresh token novo: o hash vai para o banco; o token em claro, só para o cookie. */
export interface NovoRefresh {
  usuarioId: number
  tokenHash: string
  expiraEm: Date
}

// Linhas da auditoria: `acao` diz o que aconteceu, e `entidade` e `entidadeId`, a linha de que tabela.
const ENTIDADE_USUARIO = 'usuarios'

/**
 * Trava a conta até o fim da transação, sem mudar nada, como um `UPDATE` a travaria. Tudo o que cria, troca, usa ou
 * apaga o convite começa por ela, aqui e no `usuarios.repository.ts`: assim, as mudanças entram uma de cada vez, e
 * nunca em ordens diferentes, que travariam uma à outra.
 */
async function travarConta(tx: Prisma.TransactionClient, usuarioId: number): Promise<void> {
  await tx.$executeRaw`SELECT 1 FROM usuarios WHERE id = ${usuarioId} FOR NO KEY UPDATE`
}

/** Os hashes do token e do código que a pessoa mandou. */
export interface HashesDoConvite {
  tokenHash: string
  codigoHash: string
}

const CAMPOS_DO_CONVITE = {
  usuarioId: true,
  codigoHash: true,
  tentativas: true,
  expiraEm: true,
  usuario: {
    select: {
      nome: true,
      email: true,
      perfil: true,
      ativo: true,
      trocarSenha: true,
      setores: { select: { setorId: true } },
    },
  },
} satisfies Prisma.ConviteSelect

type ConviteGravado = Prisma.ConviteGetPayload<{ select: typeof CAMPOS_DO_CONVITE }>

export type ConferenciaDoConvite =
  | { resultado: 'CERTO'; convite: ConviteGravado }
  | { resultado: 'CODIGO_ERRADO'; restantes: number }
  /** Não existe, venceu, foi bloqueado ou é de uma conta inativa ou que já tem a senha. */
  | { resultado: 'NAO_VALE' }

/**
 * Confere o token e o código com a conta travada e conta a tentativa errada. Devolve o resultado em vez de lançar o
 * erro: lançado dentro da transação, ele desfaria a contagem.
 */
async function conferirNaTransacao(
  tx: Prisma.TransactionClient,
  { tokenHash, codigoHash }: HashesDoConvite,
): Promise<ConferenciaDoConvite> {
  const achado = await tx.convite.findUnique({ where: { tokenHash }, select: { usuarioId: true } })
  if (!achado) return { resultado: 'NAO_VALE' }
  await travarConta(tx, achado.usuarioId)

  // Lido de novo, agora com a conta travada: outro pedido pode ter usado, trocado ou bloqueado o convite.
  const convite = await tx.convite.findUnique({ where: { tokenHash }, select: CAMPOS_DO_CONVITE })
  if (
    !convite ||
    !convite.usuario.ativo ||
    !convite.usuario.trocarSenha ||
    situacaoDoConvite(convite) !== 'PENDENTE'
  ) {
    return { resultado: 'NAO_VALE' }
  }
  if (!timingSafeEqual(Buffer.from(convite.codigoHash), Buffer.from(codigoHash))) {
    const { tentativas } = await tx.convite.update({
      where: { tokenHash },
      data: { tentativas: { increment: 1 } },
      select: { tentativas: true },
    })
    return { resultado: 'CODIGO_ERRADO', restantes: TENTATIVAS_DO_CONVITE - tentativas }
  }
  return { resultado: 'CERTO', convite }
}

export const authRepository = {
  /**
   * O necessário para conferir um login e registrá-lo: o perfil e os setores dizem os setores de quem entrou, que
   * a auditoria guarda. O e-mail chega em minúsculas, como é gravado.
   */
  buscarParaLogin(email: string) {
    return prisma.usuario.findUnique({
      where: { email },
      select: {
        id: true,
        senhaHash: true,
        ativo: true,
        perfil: true,
        trocarSenha: true,
        setores: { select: { setorId: true }, orderBy: { setorId: 'asc' } },
      },
    })
  },

  /** O usuário de um token de acesso, com os IDs dos setores ligados a ele. */
  buscarParaAutenticar(id: number) {
    return prisma.usuario.findUnique({
      where: { id },
      select: {
        id: true,
        nome: true,
        email: true,
        perfil: true,
        ativo: true,
        trocarSenha: true,
        setores: { select: { setorId: true }, orderBy: { setorId: 'asc' } },
      },
    })
  },

  async buscarSenhaHash(usuarioId: number): Promise<string | undefined> {
    const usuario = await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { senhaHash: true } })
    return usuario?.senhaHash
  },

  /** Nome dos setores, em ordem alfabética, para o /auth/me. */
  buscarSetores(ids: readonly number[]) {
    return prisma.setor.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, nome: true },
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
    })
  },

  /**
   * Login com sucesso, tudo ou nada: grava a sessão, o último login e a linha da auditoria. O último login
   * entra por SQL para não mexer no `atualizado_em`, que marca a última mudança no cadastro, não o acesso.
   */
  async registrarLogin(refresh: NovoRefresh, autor: Autor): Promise<void> {
    const { usuarioId } = refresh
    await prisma.$transaction([
      prisma.refreshToken.create({ data: refresh }),
      prisma.$executeRaw`UPDATE usuarios SET ultimo_login_em = ${new Date()} WHERE id = ${usuarioId}`,
      prisma.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'login',
          entidade: ENTIDADE_USUARIO,
          entidadeId: usuarioId,
          setores: [],
        }),
      }),
    ])
  },

  buscarRefresh(tokenHash: string) {
    return prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        usuarioId: true,
        expiraEm: true,
        revogadoEm: true,
        usuario: { select: { ativo: true, trocarSenha: true } },
      },
    })
  },

  /**
   * Troca um refresh pelo novo: revoga o antigo, que passa a apontar para o substituto. Devolve `false` se o
   * antigo já tinha sido revogado ou venceu, inclusive por outro pedido que chegou ao mesmo tempo: o UPDATE
   * só pega a linha ainda válida, e o PostgreSQL faz o segundo pedido esperar o primeiro terminar.
   */
  trocarRefresh(antigoId: number, novo: NovoRefresh): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const agora = new Date()
      const { count } = await tx.refreshToken.updateMany({
        where: { id: antigoId, revogadoEm: null, expiraEm: { gt: agora } },
        data: { revogadoEm: agora },
      })
      if (count === 0) return false
      const { id } = await tx.refreshToken.create({ data: novo, select: { id: true } })
      await tx.refreshToken.update({ where: { id: antigoId }, data: { substituidoPorId: id } })
      return true
    })
  },

  /**
   * As contas da entrada de demonstração que existem, pelos e-mails, com os setores. Quem decide quais aparecem
   * (ativas e com o perfil certo) e a ordem dos setores é o service.
   */
  buscarContasDeDemonstracao(emails: readonly string[]) {
    return prisma.usuario.findMany({
      where: { email: { in: [...emails] } },
      select: {
        email: true,
        nome: true,
        perfil: true,
        ativo: true,
        trocarSenha: true,
        setores: { select: { setor: { select: { id: true, nome: true } } } },
      },
    })
  },

  /** O e-mail da pessoa, para o logout saber se ela é uma conta de demonstração. */
  async buscarEmail(usuarioId: number): Promise<string | undefined> {
    const usuario = await prisma.usuario.findUnique({ where: { id: usuarioId }, select: { email: true } })
    return usuario?.email
  },

  /** Revoga uma sessão só, a do refresh deste hash, se ainda estiver aberta. */
  async revogarSessao(tokenHash: string): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: { tokenHash, revogadoEm: null },
      data: { revogadoEm: new Date() },
    })
  },

  /** Revoga todas as sessões ainda abertas da pessoa. */
  async revogarSessoes(usuarioId: number): Promise<void> {
    await prisma.refreshToken.updateMany({
      where: { usuarioId, revogadoEm: null },
      data: { revogadoEm: new Date() },
    })
  },

  /**
   * Troca de senha, tudo ou nada: grava o hash novo, desliga a obrigação de trocar, revoga todas as sessões,
   * abre a sessão nova de quem trocou e registra na auditoria, dizendo se a troca veio sem a senha atual. Devolve
   * `false`, sem mudar nada, se a conta tem um convite (a senha provisória com que a pessoa entrou já não vale, e a
   * primeira senha só se cria por ele) ou se o `trocarSenha` não é mais o de quando a sessão foi conferida: a pessoa
   * criou a senha pelo convite nesse meio tempo, e a sessão provisória de antes não a troca por outra.
   */
  async trocarSenha(
    senhaHash: string,
    trocarSenha: boolean,
    refresh: NovoRefresh,
    autor: Autor,
    dados: { semSenhaAtual: boolean },
  ): Promise<boolean> {
    const { usuarioId } = refresh
    return prisma.$transaction(async (tx) => {
      await travarConta(tx, usuarioId)
      if ((await tx.convite.count({ where: { usuarioId } })) > 0) return false
      const { count } = await tx.usuario.updateMany({
        where: { id: usuarioId, trocarSenha },
        data: { senhaHash, trocarSenha: false },
      })
      if (count === 0) return false
      await tx.refreshToken.updateMany({
        where: { usuarioId, revogadoEm: null },
        data: { revogadoEm: new Date() },
      })
      await tx.refreshToken.create({ data: refresh })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'troca_de_senha',
          entidade: ENTIDADE_USUARIO,
          entidadeId: usuarioId,
          dados,
          setores: [],
        }),
      })
      return true
    })
  },

  /** Confere o convite sem gastá-lo; só a tentativa errada fica gravada. */
  conferirConvite(hashes: HashesDoConvite): Promise<ConferenciaDoConvite> {
    return prisma.$transaction((tx) => conferirNaTransacao(tx, hashes))
  },

  /**
   * Aceita o convite, tudo ou nada: confere de novo e, com o código certo, grava a senha e o último login, desliga a
   * obrigação de trocar, apaga o convite, abre a sessão e registra na auditoria, com a própria pessoa como autora.
   */
  aceitarConvite(
    hashes: HashesDoConvite,
    {
      senhaHash,
      refresh,
      ip,
    }: { senhaHash: string; refresh: Omit<NovoRefresh, 'usuarioId'>; ip: string | null },
  ): Promise<ConferenciaDoConvite> {
    return prisma.$transaction(async (tx) => {
      const conferencia = await conferirNaTransacao(tx, hashes)
      if (conferencia.resultado !== 'CERTO') return conferencia
      const { usuarioId, usuario } = conferencia.convite
      await tx.usuario.update({
        where: { id: usuarioId },
        data: { senhaHash, trocarSenha: false, ultimoLoginEm: new Date() },
      })
      await tx.convite.delete({ where: { usuarioId } })
      await tx.refreshToken.create({ data: { usuarioId, ...refresh } })
      const setores = enxergaTodosOsSetores(usuario.perfil)
        ? []
        : usuario.setores.map(({ setorId }) => setorId)
      await tx.auditoria.create({
        data: linhaDeAuditoria(
          { usuarioId, ip, setores },
          { acao: 'aceite_de_convite', entidade: ENTIDADE_USUARIO, entidadeId: usuarioId, setores: [] },
        ),
      })
      return conferencia
    })
  },
}
