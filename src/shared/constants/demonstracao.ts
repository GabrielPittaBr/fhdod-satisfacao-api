import type { Perfil } from './perfis'

/**
 * As contas da entrada de demonstração (`/auth/demonstracao`), uma por perfil: o e-mail de cada uma, entre as
 * que o `pnpm db:demo` cria (prisma/seeds/demonstracao/dados.ts). A conta no primeiro acesso fica de fora: a
 * troca da senha que ela pede só aconteceria uma vez. O teste da demonstração confere que as quatro existem no
 * seed, com o mesmo perfil.
 */
export const CONTAS_DE_DEMONSTRACAO: Readonly<Record<Perfil, string>> = Object.freeze({
  SUPER_ADMIN: 'admin@fhdod.example',
  GESTOR: 'marta@fhdod.example',
  OUVIDORIA: 'renata@fhdod.example',
  VISUALIZADOR: 'diego@fhdod.example',
})

export const MENSAGEM_DEMONSTRACAO_DESLIGADA = 'A entrada de demonstração não está ligada neste servidor.'
export const MENSAGEM_SEM_CONTA_DE_DEMONSTRACAO =
  'A conta de demonstração deste perfil não está disponível. Carregue os dados de demonstração de novo.'
export const MENSAGEM_CONTA_DE_DEMONSTRACAO =
  'Esta é uma conta de demonstração, usada por todos que testam o sistema: ela não pode ser alterada. ' +
  'Para testar, crie outra conta.'

const EMAILS_DE_DEMONSTRACAO = new Set(Object.values(CONTAS_DE_DEMONSTRACAO))

/** O e-mail é de uma das contas da entrada de demonstração. */
export function ehContaDeDemonstracao(email: string): boolean {
  return EMAILS_DE_DEMONSTRACAO.has(email.toLowerCase())
}
