import { z } from 'zod'
import { CONFIGURACOES_PADRAO } from '../../shared/constants/configuracoes'
import { TIPOS_DE_COMENTARIO, type TipoComentario } from '../../shared/constants/tipos-de-comentario'
import {
  TIPO_COM_OPCOES,
  TIPO_ESCALA,
  TIPOS_DE_PERGUNTA,
  type TipoPergunta,
} from '../../shared/constants/tipos-de-pergunta'
import { idNoCorpo, idParams, idSchema } from '../../shared/http/parametros'

export const MENSAGEM_PERGUNTA_NAO_ENCONTRADA = 'Pergunta não encontrada.'
export const MENSAGEM_TIPO_TRAVADO =
  'Esta pergunta já tem respostas, então o tipo não pode mudar. Crie outra pergunta e desative esta.'
export const MENSAGEM_ESCOLHA_UMA_CATEGORIA = 'Escolha uma categoria'
export const MENSAGEM_CATEGORIA_INATIVA = 'Esta categoria está desativada. Escolha outra.'
export const MENSAGEM_LISTA_INCOMPLETA = 'A lista precisa ter todas as perguntas do setor'
export const MENSAGEM_LISTA_INCOMPLETA_DAS_GERAIS = 'A lista precisa ter todas as perguntas gerais'
/** O 403 de quem não enxerga todos os setores e tenta mudar o que vale para todos eles. */
export const MENSAGEM_SO_TODOS_OS_SETORES =
  'Isto vale para todos os setores: só quem cuida de todos eles pode mudar.'

const TEXTO_MINIMO = 5
/** O mesmo limite do formulário do front: pergunta curta é mais respondida. */
const TEXTO_MAXIMO = 140
const OPCOES_MINIMO = 2
const OPCOES_MAXIMO = 5
const OPCAO_MAXIMO = 80

/** Os problemas das opções, todos no campo `opcoes`, que é onde o formulário do front mostra o erro. */
export const MENSAGENS_DAS_OPCOES = {
  foraDoTipo: 'Só a pergunta de múltipla escolha tem opções',
  quantidade: `Escreva de ${OPCOES_MINIMO} a ${OPCOES_MAXIMO} opções`,
  vazia: 'Escreva o texto de cada opção',
  longa: `Use no máximo ${OPCAO_MAXIMO} caracteres em cada opção`,
  repetida: 'As opções não podem se repetir',
} as const

/** Quantas frases prontas cabem numa lista: as do motivo de uma pergunta ou as de um tipo de comentário. */
export const MAXIMO_DE_SUGESTOES = 5
/** O mesmo limite das opções: a frase vira um botão na pesquisa. */
export const SUGESTAO_MAXIMO = 80

/**
 * Os problemas de uma lista de sugestões, no campo da lista: `sugestoes` na pergunta e o tipo do comentário
 * (`ELOGIO`, `RECLAMACAO`...) nas sugestões do comentário.
 */
export const MENSAGENS_DAS_SUGESTOES = {
  foraDoTipo: 'Só a pergunta de rostinhos (1 a 5) tem sugestões',
  quantidade: `Escolha no máximo ${MAXIMO_DE_SUGESTOES} sugestões`,
  vazia: 'Escreva o texto de cada sugestão',
  longa: `Use no máximo ${SUGESTAO_MAXIMO} caracteres em cada sugestão`,
  repetida: 'As sugestões não podem se repetir',
} as const

export const tipoPerguntaSchema = z.enum(TIPOS_DE_PERGUNTA, { error: 'Escolha o tipo da pergunta' }).meta({
  id: 'TipoPergunta',
  description:
    'Escala de 1 a 5 (com os rostinhos), sim ou não, múltipla escolha ou texto livre. Uma pergunta que já ' +
    'tem respostas não muda de tipo.',
})

export const perguntaSchema = z
  .object({
    id: z.number().int(),
    setorId: z
      .number()
      .int()
      .nullable()
      .meta({
        description:
          'O setor da pergunta; `null` na pergunta geral, que entra na pesquisa de todos os setores, depois das ' +
          'perguntas de cada um.',
      }),
    categoriaId: z.number().int(),
    texto: z.string(),
    tipo: tipoPerguntaSchema,
    opcoes: z.array(z.string()).nullable().meta({
      description: 'As opções da múltipla escolha, na ordem em que aparecem; `null` nos outros tipos.',
    }),
    sugestoes: z
      .array(z.string())
      .optional()
      .meta({
        description:
          'As frases prontas do motivo da nota ruim, na ordem em que a pesquisa as mostra; só na escala de 1 a 5, ' +
          'e vazia nos outros tipos. Lista vazia: sem sugestões. A API sempre a manda; é opcional no contrato só ' +
          'para não quebrar quem já usava a pergunta.',
        example: ['Esperei muito tempo', 'Faltou informação'],
      }),
    ordem: z
      .number()
      .int()
      .meta({
        description:
          'Posição entre as perguntas do setor, ou entre as gerais: o paciente vê as ativas nesta ordem. A nova ' +
          'entra no fim.',
      }),
    ativa: z.boolean().meta({
      description: 'Só as ativas aparecem na pesquisa. Desativar não apaga nada: as respostas continuam.',
    }),
    temRespostas: z.boolean().meta({
      description: 'Já foi respondida ao menos uma vez: o tipo não pode mais mudar.',
    }),
  })
  .meta({ id: 'Pergunta', description: 'Pergunta da pesquisa de um setor, ou geral, de todos os setores.' })

/** A pergunta como a API a devolve: as sugestões vão sempre, embora sejam opcionais no contrato. */
export type Pergunta = z.output<typeof perguntaSchema> & { sugestoes: string[] }

/**
 * O que muda numa pergunta, no formato do contrato: `opcoes` é `null` fora da múltipla escolha, e `sugestoes`, a
 * lista vazia fora da escala de 1 a 5.
 */
export type ConteudoDaPergunta = Pick<Pergunta, 'texto' | 'categoriaId' | 'tipo' | 'opcoes' | 'sugestoes'>

const textoSchema = z
  .string()
  .trim()
  .min(TEXTO_MINIMO, 'Escreva a pergunta')
  .max(TEXTO_MAXIMO, `Use no máximo ${TEXTO_MAXIMO} caracteres: perguntas curtas são mais respondidas`)
  .meta({
    description: `De ${TEXTO_MINIMO} a ${TEXTO_MAXIMO} caracteres; os espaços das pontas saem.`,
    example: 'Como foi o atendimento na recepção?',
  })

const opcoesSchema = z
  .array(z.string().trim())
  .nullable()
  .optional()
  .meta({
    description:
      `Só na múltipla escolha, e nela obrigatórias: de ${OPCOES_MINIMO} a ${OPCOES_MAXIMO} opções, cada uma ` +
      `com até ${OPCAO_MAXIMO} caracteres, sem repetir (nem com maiúsculas diferentes); os espaços das ` +
      'pontas saem. Nos outros tipos, `null`, a lista vazia ou nada.',
    example: ['Sim, e entendi tudo', 'Sim, mas fiquei com dúvidas', 'Não'],
  })

const sugestoesSchema = z
  .array(z.string().trim())
  .optional()
  .meta({
    description:
      'Só na escala de 1 a 5: as frases prontas do motivo da nota ruim, que a pesquisa mostra como botões. Até ' +
      `${MAXIMO_DE_SUGESTOES} frases, cada uma com até ${SUGESTAO_MAXIMO} caracteres, sem repetir (nem com ` +
      'maiúsculas diferentes); os espaços das pontas saem. A lista vazia tira as sugestões. Sem o campo, a ' +
      'criação fica sem sugestões e a edição mantém as que a pergunta já tem; nos outros tipos, a lista vazia ou ' +
      'nada.',
    example: ['Esperei muito tempo', 'Faltou informação'],
  })

/** O primeiro problema de uma lista de sugestões, ou `undefined` se estiver certa. Vazia vale: sem sugestões. */
function problemaNasSugestoes(sugestoes: readonly string[]): string | undefined {
  if (sugestoes.length > MAXIMO_DE_SUGESTOES) return MENSAGENS_DAS_SUGESTOES.quantidade
  if (sugestoes.some((sugestao) => sugestao === '')) return MENSAGENS_DAS_SUGESTOES.vazia
  if (sugestoes.some((sugestao) => sugestao.length > SUGESTAO_MAXIMO)) return MENSAGENS_DAS_SUGESTOES.longa
  const semMaiusculas = new Set(sugestoes.map((sugestao) => sugestao.toLocaleLowerCase('pt-BR')))
  if (semMaiusculas.size < sugestoes.length) return MENSAGENS_DAS_SUGESTOES.repetida
  return undefined
}

/** O primeiro problema das sugestões para o tipo escolhido: fora da escala de 1 a 5, a lista fica vazia. */
function problemaNasSugestoesDaPergunta(
  tipo: TipoPergunta,
  sugestoes: readonly string[] | undefined,
): string | undefined {
  if (tipo !== TIPO_ESCALA) return sugestoes?.length ? MENSAGENS_DAS_SUGESTOES.foraDoTipo : undefined
  return sugestoes && problemaNasSugestoes(sugestoes)
}

/** O primeiro problema das opções para o tipo escolhido, ou `undefined` se estiverem certas. */
function problemaNasOpcoes(tipo: TipoPergunta, opcoes: string[] | null | undefined): string | undefined {
  if (tipo !== TIPO_COM_OPCOES) return opcoes?.length ? MENSAGENS_DAS_OPCOES.foraDoTipo : undefined
  if (!opcoes || opcoes.length < OPCOES_MINIMO || opcoes.length > OPCOES_MAXIMO) {
    return MENSAGENS_DAS_OPCOES.quantidade
  }
  if (opcoes.some((opcao) => opcao === '')) return MENSAGENS_DAS_OPCOES.vazia
  if (opcoes.some((opcao) => opcao.length > OPCAO_MAXIMO)) return MENSAGENS_DAS_OPCOES.longa
  const semMaiusculas = new Set(opcoes.map((opcao) => opcao.toLocaleLowerCase('pt-BR')))
  if (semMaiusculas.size < opcoes.length) return MENSAGENS_DAS_OPCOES.repetida
  return undefined
}

// ---------- POST /setores/:setorId/perguntas e PATCH /perguntas/:id ----------

/**
 * A pergunta inteira, na criação e na edição: as opções e as sugestões dependem do tipo, então os campos vão
 * sempre juntos. As sugestões podem faltar, porque chegaram depois: na edição, sem elas, ficam as que a pergunta
 * já tem. A categoria precisa existir e estar ativa, o que o service confere no banco.
 */
const dadosDaPerguntaBody = z
  .object({
    texto: textoSchema,
    categoriaId: idNoCorpo(MENSAGEM_ESCOLHA_UMA_CATEGORIA).meta({
      description:
        'Uma categoria ativa. Na edição, vale também a categoria que a pergunta já tem, mesmo desativada.',
      example: 1,
    }),
    tipo: tipoPerguntaSchema,
    opcoes: opcoesSchema,
    sugestoes: sugestoesSchema,
  })
  .superRefine(({ tipo, opcoes, sugestoes }, contexto) => {
    const problema = problemaNasOpcoes(tipo, opcoes)
    if (problema) contexto.addIssue({ code: 'custom', path: ['opcoes'], message: problema })
    const problemaDasSugestoes = problemaNasSugestoesDaPergunta(tipo, sugestoes)
    if (problemaDasSugestoes) {
      contexto.addIssue({ code: 'custom', path: ['sugestoes'], message: problemaDasSugestoes })
    }
  })

export type DadosDaPergunta = z.output<typeof dadosDaPerguntaBody>

const setorParams = z.object({ setorId: idSchema })

export const listarPerguntas = { params: setorParams }

export const criarPergunta = { params: setorParams, body: dadosDaPerguntaBody }

/** POST /perguntas-gerais: a mesma pergunta, sem setor. */
export const criarPerguntaGeral = { body: dadosDaPerguntaBody }

export const editarPergunta = { params: idParams, body: dadosDaPerguntaBody }

// ---------- PUT /setores/:setorId/perguntas/ordem ----------

const ordemBody = z.object({
  ids: z.array(idNoCorpo()).meta({
    description:
      'Os IDs de todas as perguntas do setor, ativas e inativas, na nova ordem: a primeira da lista fica na ' +
      'posição 1.',
    example: [13, 12, 14],
  }),
})

export const ordenarPerguntas = { params: setorParams, body: ordemBody }

// ---------- PUT /perguntas-gerais/ordem ----------

export const ordenarPerguntasGerais = {
  body: z.object({
    ids: z.array(idNoCorpo()).meta({
      description:
        'Os IDs de todas as perguntas gerais, ativas e inativas, na nova ordem: a primeira da lista fica na ' +
        'posição 1.',
      example: [21, 20],
    }),
  }),
}

// ---------- PATCH /perguntas/:id/status ----------

const statusBody = z.object({
  ativa: z
    .boolean()
    .meta({ description: '`true` ativa a pergunta, que volta à pesquisa; `false` a desativa.' }),
})

export const alterarStatusDaPergunta = { params: idParams, body: statusBody }

// ---------- GET e PUT /sugestoes-do-comentario ----------

/** Um exemplo de cada lista, para a documentação. */
export const EXEMPLO_DAS_SUGESTOES_DO_COMENTARIO: Record<TipoComentario, string[]> = {
  ELOGIO: ['A equipe foi muito atenciosa', 'O atendimento foi rápido'],
  RECLAMACAO: ['Esperei muito tempo', 'Faltou informação sobre o atendimento'],
  SUGESTAO: ['Avisar quanto tempo falta para ser chamado'],
  OUTRO: [],
}

/** Uma lista das sugestões do comentário, como a API a devolve. */
function listaDoComentario(tipo: TipoComentario) {
  return z.array(z.string()).meta({
    description:
      'As frases prontas deste tipo de comentário, na ordem em que a pesquisa as mostra. Vazia: sem sugestões.',
    example: EXEMPLO_DAS_SUGESTOES_DO_COMENTARIO[tipo],
  })
}

export const sugestoesDoComentarioSchema = z
  .object({
    ELOGIO: listaDoComentario('ELOGIO'),
    RECLAMACAO: listaDoComentario('RECLAMACAO'),
    SUGESTAO: listaDoComentario('SUGESTAO'),
    OUTRO: listaDoComentario('OUTRO'),
  } satisfies Record<TipoComentario, z.ZodType>)
  .meta({
    id: 'SugestoesDoComentario',
    description:
      'As frases prontas do comentário no fim da pesquisa, uma lista para cada tipo de comentário (elogio, ' +
      'reclamação, sugestão e outro). São as mesmas em todos os setores, como a nota de 0 a 10. A frase escolhida ' +
      'vai para a caixa de texto, onde a pessoa pode mudá-la: o comentário continua texto livre. Nas pesquisas ' +
      'públicas, vêm no setor; o campo é opcional lá só para não quebrar quem já usava a pesquisa, e a API sempre ' +
      'o manda.',
  })

export type SugestoesDoComentario = z.output<typeof sugestoesDoComentarioSchema>

/** Sem nenhuma sugestão: o que vale enquanto ninguém as escolheu. */
export function semSugestoesDoComentario(): SugestoesDoComentario {
  return { ELOGIO: [], RECLAMACAO: [], SUGESTAO: [], OUTRO: [] }
}

/**
 * As sugestões gravadas no JSONB das configurações, sem confiar no formato: o tipo que falta, ou que não é uma lista,
 * vale a lista vazia, e o que não é texto fica de fora. Uma gravação antiga ou feita à mão não quebra a pesquisa.
 */
export function sugestoesDoComentarioGravadas(gravadas: unknown): SugestoesDoComentario {
  const objeto =
    gravadas !== null && typeof gravadas === 'object' && !Array.isArray(gravadas)
      ? (gravadas as Record<string, unknown>)
      : {}
  const sugestoes = semSugestoesDoComentario()
  for (const tipo of TIPOS_DE_COMENTARIO) {
    const lista = objeto[tipo]
    if (Array.isArray(lista)) {
      sugestoes[tipo] = lista.filter((sugestao): sugestao is string => typeof sugestao === 'string')
    }
  }
  return sugestoes
}

/** Uma lista do pedido, com as mesmas regras das sugestões da pergunta; o erro vai no tipo (`ELOGIO`). */
function listaDoComentarioBody(tipo: TipoComentario) {
  return z
    .array(z.string().trim())
    .superRefine((sugestoes, contexto) => {
      const problema = problemaNasSugestoes(sugestoes)
      if (problema) contexto.addIssue({ code: 'custom', message: problema })
    })
    .meta({
      description:
        `Até ${MAXIMO_DE_SUGESTOES} frases, cada uma com até ${SUGESTAO_MAXIMO} caracteres, sem repetir (nem ` +
        'com maiúsculas diferentes); os espaços das pontas saem. Vazia: sem sugestões.',
      example: EXEMPLO_DAS_SUGESTOES_DO_COMENTARIO[tipo],
    })
}

/** As quatro listas, sempre juntas: o pedido substitui as sugestões inteiras. */
const sugestoesDoComentarioBody = z.object({
  ELOGIO: listaDoComentarioBody('ELOGIO'),
  RECLAMACAO: listaDoComentarioBody('RECLAMACAO'),
  SUGESTAO: listaDoComentarioBody('SUGESTAO'),
  OUTRO: listaDoComentarioBody('OUTRO'),
} satisfies Record<TipoComentario, z.ZodType>)

export const trocarSugestoesDoComentario = { body: sugestoesDoComentarioBody }

// ---------- GET e PUT /pergunta-nps ----------

export const perguntaNpsSchema = z
  .object({
    texto: z.string().meta({ description: 'O texto da pergunta.', example: CONFIGURACOES_PADRAO.nps_texto }),
  })
  .meta({
    id: 'PerguntaNps',
    description:
      'A pergunta de 0 a 10, a última da pesquisa, a mesma em todos os setores. Nas pesquisas públicas, o texto ' +
      'vem em `npsTexto`.',
  })

export type PerguntaNps = z.output<typeof perguntaNpsSchema>

export const trocarPerguntaNps = {
  body: z.object({ texto: textoSchema.meta({ example: CONFIGURACOES_PADRAO.nps_texto }) }),
}
