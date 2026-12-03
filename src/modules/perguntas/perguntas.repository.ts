import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { prisma } from '../../database/prisma'
import type { Prisma } from '../../generated/prisma/client'
import { TIPO_COM_OPCOES, TIPO_ESCALA } from '../../shared/constants/tipos-de-pergunta'
import {
  sugestoesDoComentarioGravadas,
  type ConteudoDaPergunta,
  type Pergunta,
  type SugestoesDoComentario,
} from './perguntas.schemas'

// Linhas da auditoria: as mudanças nas perguntas são ações sensíveis ("Modelo de dados", no plano).
const ENTIDADE = 'perguntas'
// As sugestões do comentário são do setor: a linha fica na tabela dele, e o setor é o da ação.
const ENTIDADE_DAS_SUGESTOES_DO_COMENTARIO = 'setores'

/** Os campos gravados da pergunta. O `temRespostas` do contrato vem dos itens das respostas. */
const CAMPOS = {
  id: true,
  setorId: true,
  categoriaId: true,
  texto: true,
  tipo: true,
  opcoes: true,
  sugestoes: true,
  ordem: true,
  ativa: true,
} satisfies Prisma.PerguntaSelect

type PerguntaGravada = Prisma.PerguntaGetPayload<{ select: typeof CAMPOS }>

/** Onde está cada pergunta do setor: o ID e a posição gravada. */
export interface Posicao {
  id: number
  ordem: number
}

/** Ativas e inativas, na ordem; no empate, a mais antiga primeiro. */
const NA_ORDEM = [{ ordem: 'asc' }, { id: 'asc' }] satisfies Prisma.PerguntaOrderByWithRelationInput[]

/**
 * A pergunta no formato do contrato: o banco guarda a lista vazia nos tipos sem opções, e a API devolve `null`.
 * As sugestões saem como lista, vazia fora da escala de 1 a 5.
 */
function paraContrato(
  { id, setorId, categoriaId, texto, tipo, opcoes, sugestoes, ordem, ativa }: PerguntaGravada,
  temRespostas: boolean,
): Pergunta {
  return {
    id,
    setorId,
    categoriaId,
    texto,
    tipo,
    opcoes: tipo === TIPO_COM_OPCOES ? opcoes : null,
    sugestoes: tipo === TIPO_ESCALA ? sugestoes : [],
    ordem,
    ativa,
    temRespostas,
  }
}

/** O que se grava de uma pergunta nova ou editada. */
function gravavel({ texto, categoriaId, tipo, opcoes, sugestoes }: ConteudoDaPergunta) {
  return { texto, categoriaId, tipo, opcoes: opcoes ?? [], sugestoes }
}

/** O conteúdo de uma pergunta, para a auditoria. */
function conteudo({ texto, categoriaId, tipo, opcoes, sugestoes }: ConteudoDaPergunta): ConteudoDaPergunta {
  return { texto, categoriaId, tipo, opcoes, sugestoes }
}

export const perguntasRepository = {
  async setorExiste(setorId: number): Promise<boolean> {
    return (await prisma.setor.count({ where: { id: setorId } })) > 0
  },

  buscarCategoria(id: number): Promise<{ ativa: boolean } | null> {
    return prisma.categoria.findUnique({ where: { id }, select: { ativa: true } })
  },

  /**
   * As perguntas do setor, ativas e inativas, na ordem. Quais já têm respostas sai de uma segunda consulta,
   * que só pergunta se existe algum item de cada uma (`some`) e usa o índice de `resposta_itens.pergunta_id`,
   * sem contar os itens.
   */
  async listar(setorId: number): Promise<Pergunta[]> {
    const [perguntas, respondidas] = await Promise.all([
      prisma.pergunta.findMany({ where: { setorId }, select: CAMPOS, orderBy: NA_ORDEM }),
      prisma.pergunta.findMany({ where: { setorId, itens: { some: {} } }, select: { id: true } }),
    ])
    const comRespostas = new Set(respondidas.map(({ id }) => id))
    return perguntas.map((pergunta) => paraContrato(pergunta, comRespostas.has(pergunta.id)))
  },

  async buscar(id: number): Promise<Pergunta | null> {
    const [pergunta, item] = await Promise.all([
      prisma.pergunta.findUnique({ where: { id }, select: CAMPOS }),
      prisma.respostaItem.findFirst({ where: { perguntaId: id }, select: { id: true } }),
    ])
    return pergunta && paraContrato(pergunta, item !== null)
  },

  /** Cria a pergunta, ativa, no fim da ordem do setor (a maior posição + 1), e registra na auditoria. */
  criar(setorId: number, nova: ConteudoDaPergunta, autor: Autor): Promise<Pergunta> {
    return prisma.$transaction(async (tx) => {
      const { _max } = await tx.pergunta.aggregate({ where: { setorId }, _max: { ordem: true } })
      const pergunta = await tx.pergunta.create({
        data: { setorId, ...gravavel(nova), ordem: (_max.ordem ?? 0) + 1 },
        select: CAMPOS,
      })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'criacao_de_pergunta',
          entidade: ENTIDADE,
          entidadeId: pergunta.id,
          setores: [setorId],
          dados: { setorId, ...conteudo(nova) },
        }),
      })
      return paraContrato(pergunta, false)
    })
  },

  /** Troca o texto, a categoria, o tipo, as opções e as sugestões, e registra o antes e o depois na auditoria. */
  editar(atual: Pergunta, nova: ConteudoDaPergunta, autor: Autor): Promise<Pergunta> {
    return prisma.$transaction(async (tx) => {
      const pergunta = await tx.pergunta.update({
        where: { id: atual.id },
        data: gravavel(nova),
        select: CAMPOS,
      })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'edicao_de_pergunta',
          entidade: ENTIDADE,
          entidadeId: atual.id,
          setores: [atual.setorId],
          dados: { setorId: atual.setorId, antes: conteudo(atual), depois: conteudo(nova) },
        }),
      })
      return paraContrato(pergunta, atual.temRespostas)
    })
  },

  /** As perguntas do setor na ordem atual, com a posição gravada de cada uma. */
  posicoes(setorId: number): Promise<Posicao[]> {
    return prisma.pergunta.findMany({
      where: { setorId },
      select: { id: true, ordem: true },
      orderBy: NA_ORDEM,
    })
  },

  /**
   * Grava a nova ordem, tudo ou nada: cada pergunta vai para a posição dela na lista (1, 2, 3...), e só as
   * que mudam de posição são gravadas. A auditoria guarda a ordem de antes e a de depois.
   */
  async ordenar(setorId: number, atuais: Posicao[], ids: number[], autor: Autor): Promise<void> {
    const posicaoAtual = new Map(atuais.map(({ id, ordem }) => [id, ordem]))
    const mudancas = ids.flatMap((id, indice) =>
      posicaoAtual.get(id) === indice + 1 ? [] : [{ id, ordem: indice + 1 }],
    )
    await prisma.$transaction([
      ...mudancas.map(({ id, ordem }) => prisma.pergunta.update({ where: { id }, data: { ordem } })),
      prisma.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'reordenacao_de_perguntas',
          entidade: ENTIDADE,
          entidadeId: null,
          setores: [setorId],
          dados: { setorId, antes: atuais.map(({ id }) => id), depois: ids },
        }),
      }),
    ])
  },

  /** As sugestões do comentário do setor, ou `null` se o setor não existir. */
  async sugestoesDoComentario(setorId: number): Promise<SugestoesDoComentario | null> {
    const setor = await prisma.setor.findUnique({
      where: { id: setorId },
      select: { sugestoesDoComentario: true },
    })
    return setor && sugestoesDoComentarioGravadas(setor.sugestoesDoComentario)
  },

  /** Grava as sugestões do comentário do setor, as quatro listas juntas, com o antes e o depois na auditoria. */
  async trocarSugestoesDoComentario(
    setorId: number,
    antes: SugestoesDoComentario,
    depois: SugestoesDoComentario,
    autor: Autor,
  ): Promise<void> {
    await prisma.$transaction([
      prisma.setor.update({ where: { id: setorId }, data: { sugestoesDoComentario: depois } }),
      prisma.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'edicao_de_sugestoes_do_comentario',
          entidade: ENTIDADE_DAS_SUGESTOES_DO_COMENTARIO,
          entidadeId: setorId,
          setores: [setorId],
          dados: { setorId, antes, depois },
        }),
      }),
    ])
  },

  /** Ativa ou desativa, e registra na auditoria. */
  async alterarStatus(pergunta: Pergunta, ativa: boolean, autor: Autor): Promise<void> {
    await prisma.$transaction([
      prisma.pergunta.update({ where: { id: pergunta.id }, data: { ativa } }),
      prisma.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'alteracao_de_status_de_pergunta',
          entidade: ENTIDADE,
          entidadeId: pergunta.id,
          setores: [pergunta.setorId],
          dados: { setorId: pergunta.setorId, ativa },
        }),
      }),
    ])
  },
}
