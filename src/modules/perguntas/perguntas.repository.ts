import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { lerConfiguracoes } from '../../database/configuracoes'
import { prisma } from '../../database/prisma'
import type { Prisma } from '../../generated/prisma/client'
import { CHAVE_DAS_SUGESTOES_DO_COMENTARIO } from '../../shared/constants/configuracoes'
import { TIPO_COM_OPCOES, TIPO_ESCALA } from '../../shared/constants/tipos-de-pergunta'
import {
  sugestoesDoComentarioGravadas,
  type ConteudoDaPergunta,
  type Pergunta,
  type PerguntaNps,
  type SugestoesDoComentario,
} from './perguntas.schemas'

// Linhas da auditoria: as mudanças nas perguntas são ações sensíveis ("Modelo de dados", no plano).
const ENTIDADE = 'perguntas'
// As sugestões do comentário e a pergunta de 0 a 10 valem para todos os setores: a linha fica nas configurações,
// sem setor na ação.
const ENTIDADE_DAS_CONFIGURACOES = 'configuracoes'

/** O setor das perguntas: `null` nas gerais, que valem para todos. */
export type SetorDasPerguntas = number | null

/** Os setores da ação na auditoria: o da pergunta, ou nenhum na geral, que o Gestor não muda. */
const setoresDaAcao = (setorId: SetorDasPerguntas) => (setorId === null ? [] : [setorId])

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

/** Onde está cada pergunta do setor, ou geral: o ID e a posição gravada. */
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
   * As perguntas do setor, ou as gerais com o setor `null`, ativas e inativas, na ordem. Quais já têm respostas
   * sai de uma segunda consulta, que só pergunta se existe algum item de cada uma (`some`) e usa o índice de
   * `resposta_itens.pergunta_id`, sem contar os itens.
   */
  async listar(setorId: SetorDasPerguntas): Promise<Pergunta[]> {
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

  /**
   * Cria a pergunta, ativa, no fim da ordem do setor ou das gerais (a maior posição + 1), e registra na
   * auditoria.
   */
  criar(setorId: SetorDasPerguntas, nova: ConteudoDaPergunta, autor: Autor): Promise<Pergunta> {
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
          setores: setoresDaAcao(setorId),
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
          setores: setoresDaAcao(atual.setorId),
          dados: { setorId: atual.setorId, antes: conteudo(atual), depois: conteudo(nova) },
        }),
      })
      return paraContrato(pergunta, atual.temRespostas)
    })
  },

  /** As perguntas do setor, ou as gerais, na ordem atual, com a posição gravada de cada uma. */
  posicoes(setorId: SetorDasPerguntas): Promise<Posicao[]> {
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
  async ordenar(setorId: SetorDasPerguntas, atuais: Posicao[], ids: number[], autor: Autor): Promise<void> {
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
          setores: setoresDaAcao(setorId),
          dados: { setorId, antes: atuais.map(({ id }) => id), depois: ids },
        }),
      }),
    ])
  },

  /** As sugestões do comentário, as mesmas em todos os setores; sem a linha nas configurações, nenhuma. */
  async sugestoesDoComentario(): Promise<SugestoesDoComentario> {
    const linha = await prisma.configuracao.findUnique({
      where: { chave: CHAVE_DAS_SUGESTOES_DO_COMENTARIO },
      select: { valor: true },
    })
    return sugestoesDoComentarioGravadas(linha?.valor)
  },

  /** Grava as sugestões do comentário, as quatro listas juntas, com o antes e o depois na auditoria. */
  async trocarSugestoesDoComentario(
    antes: SugestoesDoComentario,
    depois: SugestoesDoComentario,
    autor: Autor,
  ): Promise<void> {
    const gravacao = { valor: depois, atualizadoPorId: autor.usuarioId }
    await prisma.$transaction([
      prisma.configuracao.upsert({
        where: { chave: CHAVE_DAS_SUGESTOES_DO_COMENTARIO },
        create: { chave: CHAVE_DAS_SUGESTOES_DO_COMENTARIO, ...gravacao },
        update: gravacao,
      }),
      prisma.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'edicao_de_sugestoes_do_comentario',
          entidade: ENTIDADE_DAS_CONFIGURACOES,
          entidadeId: null,
          setores: [],
          dados: { antes, depois },
        }),
      }),
    ])
  },

  /** O texto da pergunta de 0 a 10, o das configurações (sem a linha, o padrão). */
  async perguntaNps(): Promise<PerguntaNps> {
    return { texto: (await lerConfiguracoes()).nps_texto }
  },

  /** Grava o texto da pergunta de 0 a 10, com o antes e o depois na auditoria. */
  async trocarPerguntaNps(antes: string, depois: string, autor: Autor): Promise<void> {
    const gravacao = { valor: depois, atualizadoPorId: autor.usuarioId }
    await prisma.$transaction([
      prisma.configuracao.upsert({
        where: { chave: 'nps_texto' },
        create: { chave: 'nps_texto', ...gravacao },
        update: gravacao,
      }),
      prisma.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'edicao_da_pergunta_nps',
          entidade: ENTIDADE_DAS_CONFIGURACOES,
          entidadeId: null,
          setores: [],
          dados: { antes, depois },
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
          setores: setoresDaAcao(pergunta.setorId),
          dados: { setorId: pergunta.setorId, ativa },
        }),
      }),
    ])
  },
}
