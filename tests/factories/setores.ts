import { prisma } from '../../src/database/prisma'
import type { SugestoesDoComentario } from '../../src/modules/perguntas/perguntas.schemas'
import { CHAVE_DAS_SUGESTOES_DO_COMENTARIO } from '../../src/shared/constants/configuracoes'

let criados = 0

export interface DadosDoSetor {
  nome?: string
  slug?: string
  descricao?: string | null
  ativo?: boolean
}

/** Cria um setor de teste. Sem `nome` e `slug`, inventa os dois, únicos. */
export async function criarSetor({ nome, slug, descricao = null, ativo = true }: DadosDoSetor = {}) {
  criados += 1
  return prisma.setor.create({
    data: {
      nome: nome ?? `Setor de Teste ${criados}`,
      slug: slug ?? `setor-de-teste-${criados}`,
      descricao,
      ativo,
    },
  })
}

/** Grava as frases prontas do comentário, que valem para todos os setores, como o painel as grava. */
export async function gravarSugestoesDoComentario(sugestoes: Partial<SugestoesDoComentario>) {
  await prisma.configuracao.upsert({
    where: { chave: CHAVE_DAS_SUGESTOES_DO_COMENTARIO },
    create: { chave: CHAVE_DAS_SUGESTOES_DO_COMENTARIO, valor: sugestoes },
    update: { valor: sugestoes },
  })
}
