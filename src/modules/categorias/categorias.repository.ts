import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { prisma } from '../../database/prisma'
import type { Prisma } from '../../generated/prisma/client'
import type { Categoria } from './categorias.schemas'

// Linhas da auditoria: a criação e a edição (nome e situação) de uma categoria, que não é de um setor.
const ENTIDADE = 'categorias'

/** Os campos da `Categoria` do contrato. */
const CAMPOS = { id: true, nome: true, ordem: true, ativa: true } satisfies Prisma.CategoriaSelect

/** O que a edição muda numa categoria. */
export interface DadosEditaveis {
  nome?: string
  ativa?: boolean
}

const EDITAVEIS = ['nome', 'ativa'] as const

function editaveis({ nome, ativa }: Categoria) {
  return { nome, ativa }
}

export const categoriasRepository = {
  /** Ativas e inativas, na ordem definida; no empate, a mais antiga primeiro. */
  listar(): Promise<Categoria[]> {
    return prisma.categoria.findMany({ select: CAMPOS, orderBy: [{ ordem: 'asc' }, { id: 'asc' }] })
  },

  /**
   * Cria a categoria no fim da ordem e registra na auditoria. Lança o erro `P2002` do Prisma se o nome já
   * existir, com qualquer combinação de maiúsculas (o índice único é sobre `lower(nome)`).
   */
  criar(nome: string, autor: Autor): Promise<Categoria> {
    return prisma.$transaction(async (tx) => {
      const { _max } = await tx.categoria.aggregate({ _max: { ordem: true } })
      const categoria = await tx.categoria.create({
        data: { nome, ordem: (_max.ordem ?? 0) + 1 },
        select: CAMPOS,
      })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'criacao_de_categoria',
          entidade: ENTIDADE,
          entidadeId: categoria.id,
          setores: [],
          dados: { nome },
        }),
      })
      return categoria
    })
  },

  /**
   * Muda só o que vier e registra o antes e o depois na auditoria. Devolve `null` se a categoria não existir; se
   * nada mudar, devolve a categoria como está, sem gravar. Lança `P2002` se o nome já for de outra.
   */
  editar(id: number, dados: DadosEditaveis, autor: Autor): Promise<Categoria | null> {
    return prisma.$transaction(async (tx) => {
      const atual = await tx.categoria.findUnique({ where: { id }, select: CAMPOS })
      if (!atual) return null
      const muda = EDITAVEIS.some((campo) => dados[campo] !== undefined && dados[campo] !== atual[campo])
      if (!muda) return atual

      const categoria = await tx.categoria.update({ where: { id }, data: dados, select: CAMPOS })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'edicao_de_categoria',
          entidade: ENTIDADE,
          entidadeId: id,
          setores: [],
          dados: { antes: editaveis(atual), depois: editaveis(categoria) },
        }),
      })
      return categoria
    })
  },
}
