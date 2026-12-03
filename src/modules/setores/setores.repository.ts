import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { prisma } from '../../database/prisma'
import type { Prisma } from '../../generated/prisma/client'
import { porNome } from '../../shared/rules/ordem-alfabetica'
import type { Setor } from './setores.schemas'

// Linhas da auditoria: a criação, a edição e a mudança de situação de um setor, que é o setor da ação.
const ENTIDADE = 'setores'

/** Os campos do `Setor` do contrato. */
const CAMPOS = { id: true, nome: true, slug: true, descricao: true, ativo: true } satisfies Prisma.SetorSelect

/** O que se grava num setor: a descrição já chega normalizada pelo service (vazia vira `null`). */
export interface DadosGravados {
  nome: string
  slug: string
  descricao: string | null
}

const EDITAVEIS = ['nome', 'slug', 'descricao'] as const

/** O que a edição muda num setor, para o antes e o depois da auditoria. */
function editaveis({ nome, slug, descricao }: Setor): DadosGravados {
  return { nome, slug, descricao }
}

export const setoresRepository = {
  /**
   * Setores ativos e inativos, em ordem alfabética. Com `setorIds`, só esses, filtrados na própria consulta;
   * com `null`, todos.
   */
  async listar(setorIds: readonly number[] | null): Promise<Setor[]> {
    const setores = await prisma.setor.findMany({
      where: setorIds === null ? {} : { id: { in: [...setorIds] } },
      select: CAMPOS,
    })
    return setores.sort(porNome)
  },

  /** Cria o setor e registra na auditoria. Lança o erro `P2002` do Prisma se o slug já existir. */
  criar(dados: DadosGravados, autor: Autor): Promise<Setor> {
    return prisma.$transaction(async (tx) => {
      const setor = await tx.setor.create({ data: dados, select: CAMPOS })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'criacao_de_setor',
          entidade: ENTIDADE,
          entidadeId: setor.id,
          setores: [setor.id],
          dados: { ...dados },
        }),
      })
      return setor
    })
  },

  /**
   * Muda só os campos enviados e registra o antes e o depois na auditoria. Devolve `null` se o setor não existir;
   * se nada mudar, devolve o setor como está, sem gravar nem ir para a auditoria. Lança `P2002` se o slug já for
   * de outro setor.
   */
  editar(id: number, dados: Partial<DadosGravados>, autor: Autor): Promise<Setor | null> {
    return prisma.$transaction(async (tx) => {
      const atual = await tx.setor.findUnique({ where: { id }, select: CAMPOS })
      if (!atual) return null
      const muda = EDITAVEIS.some((campo) => dados[campo] !== undefined && dados[campo] !== atual[campo])
      if (!muda) return atual

      const setor = await tx.setor.update({ where: { id }, data: dados, select: CAMPOS })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'edicao_de_setor',
          entidade: ENTIDADE,
          entidadeId: id,
          setores: [id],
          dados: { antes: { ...editaveis(atual) }, depois: { ...editaveis(setor) } },
        }),
      })
      return setor
    })
  },

  /**
   * Ativa ou desativa e registra na auditoria. Devolve `false` se o setor não existir. O setor que já está na
   * situação pedida não é gravado nem vai para a auditoria: a condição vai no próprio `UPDATE`.
   */
  alterarStatus(id: number, ativo: boolean, autor: Autor): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const { count } = await tx.setor.updateMany({ where: { id, ativo: !ativo }, data: { ativo } })
      if (count === 0) return (await tx.setor.count({ where: { id } })) > 0
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'alteracao_de_status_de_setor',
          entidade: ENTIDADE,
          entidadeId: id,
          setores: [id],
          dados: { ativo },
        }),
      })
      return true
    })
  },
}
