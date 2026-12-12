import { z } from 'zod'
import {
  DESFECHOS_DO_RETORNO,
  EVENTOS_DO_RETORNO,
  RESULTADOS_DA_LIGACAO,
  STATUS_DE_RETORNO,
  TEXTO_DO_RETORNO_MAXIMO,
  type StatusRetorno,
} from '../../shared/constants/status-de-retorno'
import { CAMPOS_DOS_FILTROS_DO_PAINEL, periodoEmOrdem } from '../../shared/http/filtros-do-painel'
import { paginacaoSchema } from '../../shared/http/pagination'
import { idParams, simOuNaoNaQuery } from '../../shared/http/parametros'
import { classificacaoSchema } from '../pesquisa/pesquisa.schemas'
import {
  comentarioDaRespostaSchema,
  statusRetornoSchema,
  telefoneMascaradoSchema,
} from '../respostas/respostas.schemas'

export const MENSAGEM_PEDIDO_NAO_ENCONTRADO = 'Pedido de retorno não encontrado.'

/** Os 409 do atendimento: o pedido não está como a ação precisa. */
export const MENSAGENS_DO_ATENDIMENTO = {
  jaAssumido: (nome: string) => `${nome} já assumiu este pedido.`,
  comOutraPessoa: (nome: string) => `Este pedido está com ${nome}.`,
  encerrado: 'Este pedido já foi encerrado.',
  assumaParaLigar: 'Assuma o pedido antes de registrar a ligação.',
  assumaParaEncerrar: 'Assuma o pedido antes de encerrar.',
  jaNaFila: 'Este pedido já está na fila.',
  assumaParaVerOTelefone: 'Assuma o pedido para ver o telefone.',
  mudou: 'Este pedido acabou de mudar. Atualize a lista e tente de novo.',
} as const

/** O que falta para o desfecho escolhido valer: um 400 no campo `desfecho`. */
export const MENSAGENS_DO_DESFECHO = {
  semContatoFeito: 'Registre antes a ligação em que a pessoa atendeu',
  semLigacao: 'Registre pelo menos uma ligação antes de encerrar',
} as const

export const MENSAGENS_DO_CORPO = {
  resultado: 'Escolha o resultado da ligação',
  conversaObrigatoria: 'Conte como foi a conversa',
  observacaoVazia: 'Escreva a observação, ou deixe-a de fora',
  desfecho: 'Escolha como o pedido terminou',
  mensagem: 'Escreva a mensagem do encerramento',
  textoLongo: `Use no máximo ${new Intl.NumberFormat('pt-BR').format(TEXTO_DO_RETORNO_MAXIMO)} caracteres`,
} as const

export const MENSAGEM_STATUS_DO_FILTRO = `Use um ou mais status, separados por vírgula: ${STATUS_DE_RETORNO.join(', ')}`

// ---------- Respostas ----------

export const resultadoDaLigacaoSchema = z
  .enum(RESULTADOS_DA_LIGACAO, { error: MENSAGENS_DO_CORPO.resultado })
  .meta({
    id: 'ResultadoDaLigacao',
    description:
      'Como terminou a tentativa: a pessoa atendeu, não atendeu, caiu na caixa postal ou o número era de outra ' +
      'pessoa (ou não existe).',
  })

export const desfechoDoRetornoSchema = z
  .enum(DESFECHOS_DO_RETORNO, { error: MENSAGENS_DO_CORPO.desfecho })
  .meta({
    id: 'DesfechoDoRetorno',
    description:
      'Como o pedido terminou. `CONTATO_FEITO`: conversaram com a pessoa, e exige uma ligação `ATENDEU`. ' +
      '`SEM_CONTATO` e `NUMERO_ERRADO`: exigem pelo menos uma ligação registrada.',
  })

export const eventoDoRetornoSchema = z.enum(EVENTOS_DO_RETORNO).meta({
  id: 'EventoDoRetorno',
  description: 'O passo do atendimento: alguém assumiu, ligou, devolveu para a fila ou encerrou.',
})

export const pessoaDoRetornoSchema = z.object({ id: z.number().int(), nome: z.string() }).meta({
  id: 'PessoaDoRetorno',
  description: 'Alguém do painel que atende ou atendeu um pedido de retorno, com o nome de hoje.',
})

const ultimaLigacaoSchema = z.object({
  resultado: resultadoDaLigacaoSchema,
  em: z.iso.datetime().meta({ description: 'Quando a ligação foi registrada, em UTC.' }),
})

const encerramentoSchema = z.object({
  desfecho: desfechoDoRetornoSchema,
  mensagem: z.string().meta({
    description: 'O que ficou resolvido, escrito por quem encerrou. É dado do paciente, como o telefone.',
  }),
  em: z.iso.datetime().meta({ description: 'Quando o pedido foi encerrado, em UTC.' }),
  por: pessoaDoRetornoSchema,
})

// Os campos do atendimento entraram no ticket 32. São opcionais só no contrato, para os tipos novos não quebrarem
// quem já usava a lista: a API sempre os manda. Todo campo que pode ser `null` leva a própria descrição: sem ela, o
// gerador do OpenAPI aponta o componente e põe o `null` nele, também onde ele é obrigatório (o `usuario` e o `por`).
const CAMPOS_DO_PEDIDO = {
  id: z.number().int().meta({ description: 'O ID do pedido, o de `/contatos/{id}`.' }),
  respostaId: z.number().int().meta({ description: 'A avaliação do pedido, a de `/respostas/{id}`.' }),
  setor: z.string().meta({ description: 'O nome do setor da avaliação, também se ele estiver desativado.' }),
  dataAtendimento: z.iso.date().meta({ description: 'O dia do atendimento, em AAAA-MM-DD.' }),
  nps: z.number().int().meta({ description: 'A nota de 0 a 10.', example: 3 }),
  classificacao: classificacaoSchema,
  comentario: comentarioDaRespostaSchema
    .nullable()
    .meta({ description: 'O comentário da avaliação, se houver.' }),
  telefoneMascarado: telefoneMascaradoSchema,
  consentimentoEm: z.iso.datetime().meta({
    description: 'O instante em que o paciente deixou o telefone e autorizou o contato, em UTC.',
  }),
  status: statusRetornoSchema,
  responsavel: pessoaDoRetornoSchema.nullable().optional().meta({
    description:
      'Quem está com o pedido ou, no encerrado, quem o encerrou; `null` na fila. A API sempre o manda.',
  }),
  assumidoEm: z.iso.datetime().nullable().optional().meta({
    description: 'Quando o responsável assumiu o pedido, em UTC; `null` na fila. A API sempre o manda.',
  }),
  ligacoes: z
    .number()
    .int()
    .optional()
    .meta({
      description:
        'Quantas ligações foram registradas no pedido, de qualquer pessoa, também antes de uma devolução. A API ' +
        'sempre o manda.',
      example: 2,
    }),
  ultimaLigacao: ultimaLigacaoSchema.nullable().optional().meta({
    description: 'A última ligação registrada; `null` sem ligação. A API sempre a manda.',
  }),
  encerramento: encerramentoSchema.nullable().optional().meta({
    description: 'Como, quando e por quem o pedido foi encerrado; `null` até lá. A API sempre o manda.',
  }),
}

export const pedidoRetornoSchema = z.object(CAMPOS_DO_PEDIDO).meta({
  id: 'PedidoRetorno',
  description: 'Um paciente que pediu para o hospital ligar, e em que pé está o atendimento.',
})

/** O pedido como a API o devolve: os campos do atendimento vão sempre, embora sejam opcionais no contrato. */
export type PedidoRetorno = Required<z.output<typeof pedidoRetornoSchema>>

export const passoDoRetornoSchema = z
  .object({
    evento: eventoDoRetornoSchema,
    statusAnterior: statusRetornoSchema,
    statusNovo: statusRetornoSchema,
    resultado: resultadoDaLigacaoSchema
      .nullable()
      .meta({ description: 'Como terminou a ligação; `null` nos outros eventos.' }),
    observacao: z
      .string()
      .nullable()
      .meta({
        description:
          'Como foi a conversa, na ligação; por que o pedido voltou para a fila, na devolução; a mensagem, no ' +
          'encerramento. `null` quando nada foi escrito e em quem assumiu. É dado do paciente, como o telefone.',
      }),
    usuario: pessoaDoRetornoSchema,
    em: z.iso.datetime().meta({ description: 'Quando, em UTC, pela hora do servidor.' }),
  })
  .meta({
    id: 'PassoDoRetorno',
    description: 'Uma linha do histórico de um pedido de retorno.',
  })

export type PassoDoRetorno = z.output<typeof passoDoRetornoSchema>

export const pedidoRetornoDetalheSchema = z
  .object({
    ...CAMPOS_DO_PEDIDO,
    historico: z
      .array(passoDoRetornoSchema)
      .meta({ description: 'Os passos do atendimento, do mais antigo para o mais recente.' }),
  })
  .meta({
    id: 'PedidoRetornoDetalhe',
    description: 'Um pedido de retorno, como na lista, com o histórico do atendimento.',
  })

export type PedidoRetornoDetalhe = Required<z.output<typeof pedidoRetornoDetalheSchema>>

export const telefoneReveladoSchema = z.object({
  telefone: z.string().meta({
    description: 'O número completo, só os dígitos, com o DDD (10 ou 11 dígitos).',
    example: '51999990042',
  }),
})

export type TelefoneRevelado = z.output<typeof telefoneReveladoSchema>

// ---------- Requisições ----------

function ehStatus(valor: string): valor is StatusRetorno {
  return (STATUS_DE_RETORNO as readonly string[]).includes(valor)
}

/** Um ou mais status, separados por vírgula (`NOVO,PENDENTE`), que saem como lista, sem repetir. */
const statusNaQuery = z.string({ error: MENSAGEM_STATUS_DO_FILTRO }).transform((texto, contexto) => {
  const pedidos = [...new Set(texto.split(','))]
  if (pedidos.every(ehStatus)) return pedidos
  contexto.addIssue({ code: 'custom', message: MENSAGEM_STATUS_DO_FILTRO })
  return z.NEVER
})

const listaQuery = z
  .object({
    inicio: CAMPOS_DOS_FILTROS_DO_PAINEL.inicio,
    fim: CAMPOS_DOS_FILTROS_DO_PAINEL.fim,
    base: CAMPOS_DOS_FILTROS_DO_PAINEL.base,
    setorId: CAMPOS_DOS_FILTROS_DO_PAINEL.setorId,
    status: statusNaQuery.optional().meta({
      description:
        `Só os pedidos nestes status: um ou mais de \`${STATUS_DE_RETORNO.join('`, `')}\`, separados por vírgula. ` +
        'A fila é `NOVO,PENDENTE`. Sem ele, todos.',
      example: 'NOVO,PENDENTE',
    }),
    meus: simOuNaoNaQuery.optional().meta({
      description:
        '`true`: só os pedidos que estão com quem pergunta, em atendimento. Os que a pessoa já encerrou ficam de ' +
        'fora. `false`, ou sem ele: todos.',
    }),
    pagina: paginacaoSchema.shape.pagina,
    porPagina: paginacaoSchema.shape.porPagina,
  })
  .superRefine(periodoEmOrdem)

export const listarContatos = { query: listaQuery }

export type FiltrosDosContatos = z.output<typeof listaQuery>

export const buscarContato = { params: idParams }

export const revelarTelefone = { params: idParams }

export const assumirPedido = { params: idParams }

/** Um texto do atendimento: sem os espaços das pontas, não vazio e até o limite. */
function textoDoRetorno(vazio: string) {
  return z
    .string({ error: vazio })
    .trim()
    .min(1, vazio)
    .max(TEXTO_DO_RETORNO_MAXIMO, MENSAGENS_DO_CORPO.textoLongo)
}

const LIMITE_DO_TEXTO = `Até ${TEXTO_DO_RETORNO_MAXIMO} caracteres, não vazio; os espaços das pontas saem.`

export const novaLigacaoSchema = z
  .object({
    resultado: resultadoDaLigacaoSchema,
    observacao: textoDoRetorno(MENSAGENS_DO_CORPO.observacaoVazia)
      .optional()
      .meta({
        description: `Como foi a conversa. Obrigatória quando a pessoa atendeu. ${LIMITE_DO_TEXTO}`,
        example: 'Contou que esperou duas horas na recepção. Vou falar com o setor e ligar de novo.',
      }),
  })
  .superRefine(({ resultado, observacao }, contexto) => {
    if (resultado === 'ATENDEU' && observacao === undefined) {
      contexto.addIssue({
        code: 'custom',
        path: ['observacao'],
        message: MENSAGENS_DO_CORPO.conversaObrigatoria,
      })
    }
  })
  .meta({ id: 'NovaLigacao', description: 'Uma tentativa de ligação. A hora é a do servidor.' })

export type NovaLigacao = z.output<typeof novaLigacaoSchema>

export const registrarLigacao = { params: idParams, body: novaLigacaoSchema }

export const devolucaoSchema = z
  .object({
    observacao: textoDoRetorno(MENSAGENS_DO_CORPO.observacaoVazia)
      .optional()
      .meta({
        description: `Por que o pedido volta para a fila, se a pessoa quiser contar. ${LIMITE_DO_TEXTO}`,
        example: 'A pessoa pediu para ligar à tarde, e eu saio ao meio-dia.',
      }),
  })
  .meta({ id: 'DevolucaoDoRetorno', description: 'A devolução de um pedido para a fila.' })

export type DevolucaoDoRetorno = z.output<typeof devolucaoSchema>

/** Sem nada a contar, o corpo pode nem vir. */
export const devolverPedido = { params: idParams, body: devolucaoSchema.default({}) }

export const novoEncerramentoSchema = z
  .object({
    desfecho: desfechoDoRetornoSchema,
    mensagem: textoDoRetorno(MENSAGENS_DO_CORPO.mensagem).meta({
      description: `O que ficou resolvido. ${LIMITE_DO_TEXTO}`,
      example: 'Paciente atendido. Explicamos o horário de visitas e ele agradeceu o retorno.',
    }),
  })
  .meta({ id: 'NovoEncerramento', description: 'O desfecho e a mensagem que encerram um pedido.' })

export type NovoEncerramento = z.output<typeof novoEncerramentoSchema>

export const encerrarPedido = { params: idParams, body: novoEncerramentoSchema }
