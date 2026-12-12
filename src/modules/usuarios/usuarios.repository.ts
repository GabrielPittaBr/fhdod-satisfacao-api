import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { prisma } from '../../database/prisma'
import type { Prisma } from '../../generated/prisma/client'
import type { Perfil } from '../../shared/constants/perfis'
import { situacaoDoConvite } from '../../shared/rules/convite'
import { porNome } from '../../shared/rules/ordem-alfabetica'
import type { RegistroDoConvite } from '../../shared/security/convite'
import type { DadosDoNovoUsuario, Usuario } from './usuarios.schemas'

// Linhas da auditoria: as mudanças de perfil, de setores, de status e de senha são ações sensíveis.
const ENTIDADE = 'usuarios'

/** Os campos do `Usuario` do contrato. A senha e os hashes do convite nunca saem daqui. */
const CAMPOS = {
  id: true,
  nome: true,
  email: true,
  perfil: true,
  ativo: true,
  trocarSenha: true,
  ultimoLoginEm: true,
  setores: { select: { setorId: true }, orderBy: { setorId: 'asc' } },
  convite: { select: { tentativas: true, expiraEm: true } },
} satisfies Prisma.UsuarioSelect

type UsuarioGravado = Prisma.UsuarioGetPayload<{ select: typeof CAMPOS }>

function paraContrato({
  id,
  nome,
  email,
  perfil,
  ativo,
  trocarSenha,
  ultimoLoginEm,
  setores,
  convite,
}: UsuarioGravado): Usuario {
  return {
    id,
    nome,
    email,
    perfil,
    ativo,
    trocarSenha,
    convite: convite && {
      situacao: situacaoDoConvite(convite),
      expiraEm: convite.expiraEm.toISOString(),
    },
    setorIds: setores.map(({ setorId }) => setorId),
    ultimoLoginEm: ultimoLoginEm?.toISOString() ?? null,
  }
}

/**
 * Revoga as sessões ainda abertas da pessoa, como o `authService.encerrarSessoes`, mas para entrar na mesma
 * transação da mudança: a conta desativada ou com a senha redefinida nunca fica com uma sessão viva.
 */
function revogacaoDasSessoes(usuarioId: number) {
  return prisma.refreshToken.updateMany({
    where: { usuarioId, revogadoEm: null },
    data: { revogadoEm: new Date() },
  })
}

/** Apaga o convite da conta, se houver, para entrar na mesma transação da mudança. */
function exclusaoDoConvite(usuarioId: number) {
  return prisma.convite.deleteMany({ where: { usuarioId } })
}

// O convite de uma conta só muda com a linha dela em `usuarios` travada: toda transação que o cria, troca, usa ou
// apaga começa por um `UPDATE` (ou um `SELECT ... FOR NO KEY UPDATE`, no `auth.repository.ts`) na conta.

export const usuariosRepository = {
  /** Todas as contas, ativas e inativas, em ordem alfabética. */
  async listar(): Promise<Usuario[]> {
    const usuarios = await prisma.usuario.findMany({ select: CAMPOS })
    return usuarios.map(paraContrato).sort(porNome)
  },

  async buscar(id: number): Promise<Usuario | null> {
    const usuario = await prisma.usuario.findUnique({ where: { id }, select: CAMPOS })
    return usuario && paraContrato(usuario)
  },

  /**
   * Cria a conta, ativa e sem a senha da pessoa, com o convite, e registra na auditoria. Lança o `P2002` do Prisma
   * se o e-mail já for de outra conta.
   */
  criar(
    { nome, email, perfil }: DadosDoNovoUsuario,
    senhaHash: string,
    convite: RegistroDoConvite,
    autor: Autor,
  ): Promise<Usuario> {
    return prisma.$transaction(async (tx) => {
      const usuario = await tx.usuario.create({
        data: { nome, email, perfil, senhaHash, trocarSenha: true, convite: { create: convite } },
        select: CAMPOS,
      })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'criacao_de_usuario',
          entidade: ENTIDADE,
          entidadeId: usuario.id,
          setores: [],
          dados: { nome, email, perfil },
        }),
      })
      return paraContrato(usuario)
    })
  },

  /**
   * Muda o nome e o perfil. Cada mudança vai para a auditoria numa linha, com o antes e o depois: a do nome
   * (`alteracao_de_nome_do_usuario`) e a do perfil (`alteracao_de_perfil`).
   */
  editar(atual: Usuario, dados: { nome: string; perfil: Perfil }, autor: Autor): Promise<Usuario> {
    const mudancas = [
      ...(dados.nome === atual.nome
        ? []
        : [{ acao: 'alteracao_de_nome_do_usuario' as const, antes: atual.nome, depois: dados.nome }]),
      ...(dados.perfil === atual.perfil
        ? []
        : [{ acao: 'alteracao_de_perfil' as const, antes: atual.perfil, depois: dados.perfil }]),
    ]
    return prisma.$transaction(async (tx) => {
      const usuario = await tx.usuario.update({ where: { id: atual.id }, data: dados, select: CAMPOS })
      await tx.auditoria.createMany({
        data: mudancas.map(({ acao, antes, depois }) =>
          linhaDeAuditoria(autor, {
            acao,
            entidade: ENTIDADE,
            entidadeId: atual.id,
            setores: [],
            dados: { antes, depois },
          }),
        ),
      })
      return paraContrato(usuario)
    })
  },

  /** Todos os IDs são de setores cadastrados, ativos ou inativos. A lista chega sem repetidos. */
  async setoresExistem(setorIds: readonly number[]): Promise<boolean> {
    return (await prisma.setor.count({ where: { id: { in: [...setorIds] } } })) === setorIds.length
  },

  /** Troca os setores da pessoa pelos da lista, tudo ou nada, e registra o antes e o depois na auditoria. */
  async definirSetores(atual: Usuario, setorIds: number[], autor: Autor): Promise<void> {
    await prisma.$transaction([
      prisma.usuarioSetor.deleteMany({ where: { usuarioId: atual.id } }),
      prisma.usuarioSetor.createMany({ data: setorIds.map((setorId) => ({ usuarioId: atual.id, setorId })) }),
      prisma.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'alteracao_de_setores_do_usuario',
          entidade: ENTIDADE,
          entidadeId: atual.id,
          setores: [...atual.setorIds, ...setorIds],
          dados: { antes: atual.setorIds, depois: setorIds },
        }),
      }),
    ])
  },

  /**
   * Ativa ou desativa, e registra na auditoria. Desativar revoga as sessões da pessoa e apaga o convite, na mesma
   * transação.
   */
  async alterarStatus(atual: Usuario, ativo: boolean, autor: Autor): Promise<void> {
    await prisma.$transaction([
      prisma.usuario.update({ where: { id: atual.id }, data: { ativo } }),
      ...(ativo ? [] : [revogacaoDasSessoes(atual.id), exclusaoDoConvite(atual.id)]),
      prisma.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'alteracao_de_status_de_usuario',
          entidade: ENTIDADE,
          entidadeId: atual.id,
          setores: [],
          dados: { ativo },
        }),
      }),
    ])
  },

  /**
   * Grava o hash da senha provisória nova, obriga a troca no próximo acesso, revoga as sessões, apaga o convite e
   * registra na auditoria, sem a senha, tudo ou nada.
   */
  async redefinirSenha(atual: Usuario, senhaHash: string, autor: Autor): Promise<void> {
    await prisma.$transaction([
      prisma.usuario.update({ where: { id: atual.id }, data: { senhaHash, trocarSenha: true } }),
      revogacaoDasSessoes(atual.id),
      exclusaoDoConvite(atual.id),
      prisma.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'redefinicao_de_senha',
          entidade: ENTIDADE,
          entidadeId: atual.id,
          setores: [],
        }),
      }),
    ])
  },

  /**
   * Troca o convite da conta por outro, tudo ou nada: a senha de antes (a provisória, se houver) dá lugar ao hash de
   * um segredo que ninguém conhece, as sessões caem e a auditoria registra, sem o token e sem o código. Devolve
   * `false`, sem mudar nada, se a conta não está ativa ou a pessoa já criou a senha: o `UPDATE` confere isso de novo,
   * porque ela pode ter aceitado o convite de antes nesse meio tempo.
   */
  gerarConvite(
    usuarioId: number,
    senhaHash: string,
    convite: RegistroDoConvite,
    autor: Autor,
  ): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const { count } = await tx.usuario.updateMany({
        where: { id: usuarioId, ativo: true, trocarSenha: true },
        data: { senhaHash },
      })
      if (count === 0) return false
      const novo = { ...convite, tentativas: 0, criadoEm: new Date() }
      await tx.convite.upsert({ where: { usuarioId }, create: { usuarioId, ...novo }, update: novo })
      await tx.refreshToken.updateMany({
        where: { usuarioId, revogadoEm: null },
        data: { revogadoEm: new Date() },
      })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'geracao_de_convite',
          entidade: ENTIDADE,
          entidadeId: usuarioId,
          setores: [],
        }),
      })
      return true
    })
  },
}
