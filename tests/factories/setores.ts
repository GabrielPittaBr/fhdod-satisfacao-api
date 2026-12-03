import { prisma } from '../../src/database/prisma'
import type { SugestoesDoComentario } from '../../src/modules/perguntas/perguntas.schemas'

let criados = 0

export interface DadosDoSetor {
  nome?: string
  slug?: string
  descricao?: string | null
  ativo?: boolean
  /** As frases prontas do comentário; padrão: nenhuma, como o banco grava. */
  sugestoesDoComentario?: Partial<SugestoesDoComentario>
}

/** Cria um setor de teste. Sem `nome` e `slug`, inventa os dois, únicos. */
export async function criarSetor({
  nome,
  slug,
  descricao = null,
  ativo = true,
  sugestoesDoComentario,
}: DadosDoSetor = {}) {
  criados += 1
  return prisma.setor.create({
    data: {
      nome: nome ?? `Setor de Teste ${criados}`,
      slug: slug ?? `setor-de-teste-${criados}`,
      descricao,
      ativo,
      sugestoesDoComentario,
    },
  })
}
