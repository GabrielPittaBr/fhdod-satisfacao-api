import { z } from 'zod'
import { STATUS_DE_RETORNO } from '../../shared/constants/status-de-retorno'
import { canalSchema } from '../../shared/http/canal'
import { CAMPOS_DOS_FILTROS_DO_PAINEL, periodoEmOrdem } from '../../shared/http/filtros-do-painel'
import { paginacaoSchema } from '../../shared/http/pagination'
import { idParams, simOuNaoNaQuery } from '../../shared/http/parametros'
import { DIGITOS_ESCONDIDOS } from '../../shared/rules/telefone'
import { tipoPerguntaSchema } from '../perguntas/perguntas.schemas'
import { classificacaoSchema, tipoComentarioSchema } from '../pesquisa/pesquisa.schemas'

export const MENSAGEM_RESPOSTA_NAO_ENCONTRADA = 'Resposta não encontrada.'

/** Por onde a lista de respostas pode ser ordenada. */
export const ORDENACOES_DAS_RESPOSTAS = ['dataAtendimento', 'enviadoEm', 'nps'] as const

export type OrdenacaoDasRespostas = (typeof ORDENACOES_DAS_RESPOSTAS)[number]

export const ORDENS = ['asc', 'desc'] as const

/** A avaliação chegou à nota de 0 a 10 ou parou antes dela. */
export const SITUACOES_DA_AVALIACAO = ['CONCLUIDA', 'INTERROMPIDA'] as const

export type SituacaoDaAvaliacao = (typeof SITUACOES_DA_AVALIACAO)[number]

export type Ordem = (typeof ORDENS)[number]

export const MENSAGENS_DA_LISTA = {
  ordenarPor: 'Ordene pela data do atendimento, pela data do envio ou pelo NPS',
  ordem: 'Escolha a ordem crescente ou decrescente',
  situacao: 'Escolha concluídas ou interrompidas',
} as const

// ---------- Respostas ----------

export const statusRetornoSchema = z.enum(STATUS_DE_RETORNO).meta({
  id: 'StatusRetorno',
  description:
    'Onde está o retorno ao paciente. `NOVO`: na fila, sem ninguém ter ligado. `EM_ATENDIMENTO`: alguém assumiu e ' +
    'está tentando o contato. `PENDENTE`: já teve ligação e foi devolvido para a fila. `RESOLVIDO`: encerrado, só ' +
    'para consulta.',
})

export const telefoneMascaradoSchema = z.string().meta({
  description:
    `Os 4 últimos dígitos depois de \`${DIGITOS_ESCONDIDOS}\`, montados sem decifrar o número. O número ` +
    'completo só sai em `POST /contatos/{id}/revelar-telefone`.',
  example: `${DIGITOS_ESCONDIDOS} 0042`,
})

/** O comentário de uma avaliação, no detalhe da resposta e nos pedidos de retorno. */
export const comentarioDaRespostaSchema = z.object({
  tipo: tipoComentarioSchema,
  texto: z.string(),
})

const dataAtendimentoSchema = z.iso.date().meta({ description: 'O dia do atendimento, em AAAA-MM-DD.' })

const npsDaRespostaSchema = z
  .number()
  .int()
  .nullable()
  .meta({ description: 'A nota de 0 a 10; `null` na avaliação que parou antes dela.', example: 9 })

const CAMPOS_DO_RESUMO = {
  id: z.number().int(),
  setorId: z.number().int(),
  setor: z.string().meta({ description: 'O nome do setor, também se ele estiver desativado.' }),
  canal: canalSchema,
  dataAtendimento: dataAtendimentoSchema,
  turno: z.string().meta({ description: 'O nome do turno do atendimento.' }),
  nps: npsDaRespostaSchema,
  classificacao: classificacaoSchema,
  enviadoEm: z.iso.datetime().meta({
    description:
      'O instante da primeira resposta da avaliação, em UTC: desde o ticket 30, cada resposta é gravada na ' +
      'hora, e a avaliação nasce na primeira.',
  }),
  concluida: z
    .boolean()
    .optional()
    .meta({
      description:
        'A pessoa chegou à nota de 0 a 10. `false` na avaliação interrompida, que tem só as respostas dadas ' +
        'até ali. A API sempre o manda; é opcional no contrato só para não quebrar quem já usava a lista.',
    }),
  temComentario: z.boolean().meta({ description: 'O paciente deixou um comentário.' }),
  temMotivo: z
    .boolean()
    .optional()
    .meta({
      description:
        'O paciente contou o motivo de pelo menos uma nota ruim de 1 a 5. A API sempre o manda; é opcional no ' +
        'contrato só para não quebrar quem já usava a lista.',
    }),
  pediuRetorno: z.boolean().meta({ description: 'O paciente deixou o telefone para o hospital ligar.' }),
}

export const respostaResumoSchema = z
  .object(CAMPOS_DO_RESUMO)
  .meta({ id: 'RespostaResumo', description: 'Uma avaliação na lista de respostas.' })

export type RespostaResumo = z.output<typeof respostaResumoSchema>

export const itemRespostaSchema = z
  .object({
    perguntaId: z.number().int(),
    perguntaTexto: z.string().meta({
      description: 'O texto da pergunta como o paciente leu, copiado no momento da resposta.',
    }),
    categoria: z.string().meta({ description: 'A categoria da pergunta no momento da resposta.' }),
    tipo: tipoPerguntaSchema,
    valorNumero: z
      .number()
      .int()
      .nullable()
      .meta({ description: 'A nota de 1 a 5, na escala; `null` nos outros tipos.' }),
    valorTexto: z
      .string()
      .nullable()
      .meta({
        description:
          '`SIM` ou `NAO` no sim ou não, a opção escolhida na múltipla escolha e o texto no texto livre; ' +
          '`null` na escala.',
      }),
    classificacao: classificacaoSchema.nullable().meta({
      description:
        'A da nota de 1 a 5, com os limites da escala de quando a avaliação nasceu (no padrão, 1 é baixíssima e 2 ' +
        'e 3 são baixas); `null` nos outros tipos.',
    }),
    motivo: z
      .string()
      .nullable()
      .optional()
      .meta({
        description:
          'O que não foi bom, na nota de 1 a 5 até o limite do motivo, escrito pelo paciente; `null` quando ' +
          'ele pulou ou nos outros tipos. A API sempre o manda.',
      }),
  })
  .meta({ id: 'ItemResposta', description: 'Uma pergunta respondida, como o paciente a viu.' })

export type ItemResposta = z.output<typeof itemRespostaSchema>

const equipeDoPlantaoSchema = z
  .object({
    status: z.enum(['VINCULADA_EQUIPE', 'NAO_VINCULADA']).meta({
      description:
        '`VINCULADA_EQUIPE`: a escala tinha alguém no setor, no dia e no turno. `NAO_VINCULADA`: a escala cobre o ' +
        'dia, e o turno estava vazio.',
    }),
    profissionais: z
      .array(
        z.object({
          nome: z.string().meta({ example: 'Rodrigo Pires' }),
          funcao: z
            .string()
            .nullable()
            .meta({ description: 'A função no plantão.', example: 'Médico plantonista' }),
          inicio: z.string().meta({ description: 'O início do plantão, em HH:mm.', example: '19:00' }),
          fim: z.string().meta({ description: 'O fim do plantão, em HH:mm.', example: '07:00' }),
          daVespera: z.boolean().meta({
            description: 'O plantão da noite da véspera, que pega a madrugada do dia do atendimento.',
          }),
        }),
      )
      .meta({ description: 'Quem estava escalado: os da véspera primeiro, e depois em ordem alfabética.' }),
  })
  .meta({
    id: 'EquipeDoPlantao',
    description:
      'Quem estava no plantão do setor, no dia e no turno do atendimento, pela escala importada. A avaliação fica ' +
      'ligada à equipe, nunca a um profissional sozinho: a pesquisa não pergunta quem atendeu. No detalhe da ' +
      'avaliação, `equipe` é `null` quando nenhuma escala importada cobre o dia do atendimento; a API sempre manda ' +
      'o campo.',
  })

export type EquipeDoPlantao = z.output<typeof equipeDoPlantaoSchema>

export const respostaDetalheSchema = z
  .object({
    ...CAMPOS_DO_RESUMO,
    itens: z
      .array(itemRespostaSchema)
      .meta({ description: 'As perguntas, na ordem em que o paciente as viu.' }),
    comentario: comentarioDaRespostaSchema.nullable().meta({ description: 'O comentário, se houver.' }),
    contato: z
      .object({
        id: z.number().int().meta({ description: 'O ID do pedido de retorno, o de `/contatos/{id}`.' }),
        telefoneMascarado: telefoneMascaradoSchema,
        status: statusRetornoSchema,
      })
      .nullable()
      .meta({ description: 'O pedido de retorno, se o paciente deixou o telefone; o número vem mascarado.' }),
    // Sem `.meta()` próprio: com a descrição no campo, o gerador do OpenAPI repete o objeto no lugar do `$ref`.
    // Opcional só no contrato, para os tipos novos não quebrarem o front: a API sempre manda o campo.
    equipe: equipeDoPlantaoSchema.nullable().optional(),
  })
  .meta({
    id: 'RespostaDetalhe',
    description:
      'Uma avaliação inteira: o resumo, as perguntas, o comentário, o pedido de retorno e quem estava no plantão.',
  })

export type RespostaDetalhe = z.output<typeof respostaDetalheSchema>

// ---------- Requisições ----------

const listaQuery = z
  .object({
    ...CAMPOS_DOS_FILTROS_DO_PAINEL,
    classificacao: classificacaoSchema.optional(),
    situacao: z
      .enum(SITUACOES_DA_AVALIACAO, { error: MENSAGENS_DA_LISTA.situacao })
      .optional()
      .meta({
        description:
          '`CONCLUIDA`: só as avaliações que chegaram à nota de 0 a 10; `INTERROMPIDA`: só as que pararam antes. ' +
          'Sem ele, todas.',
      }),
    comComentario: simOuNaoNaQuery.optional().meta({
      description: '`true`: só as avaliações com comentário; `false`: só as sem. Sem ele, todas.',
    }),
    comRetorno: simOuNaoNaQuery.optional().meta({
      description: '`true`: só as avaliações com pedido de retorno; `false`: só as sem. Sem ele, todas.',
    }),
    pagina: paginacaoSchema.shape.pagina,
    porPagina: paginacaoSchema.shape.porPagina,
    ordenarPor: z
      .enum(ORDENACOES_DAS_RESPOSTAS, { error: MENSAGENS_DA_LISTA.ordenarPor })
      .default('enviadoEm')
      .meta({
        description:
          'O dia do atendimento, o instante do envio ou o NPS. No empate, a de ID maior primeiro na ordem ' +
          '`desc` e a de ID menor na `asc`. Pelo NPS, as avaliações sem a nota vêm no fim, nas duas ordens.',
      }),
    ordem: z
      .enum(ORDENS, { error: MENSAGENS_DA_LISTA.ordem })
      .default('desc')
      .meta({ description: '`asc`, do menor para o maior; `desc`, do maior para o menor.' }),
  })
  .superRefine(periodoEmOrdem)

export const listarRespostas = { query: listaQuery }

export type FiltrosDaListaDeRespostas = z.output<typeof listaQuery>

export const buscarResposta = { params: idParams }
