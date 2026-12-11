import { z } from 'zod'
import { FAIXAS_DAS_CONFIGURACOES } from '../../shared/constants/configuracoes'
import { TIPOS_DE_COMENTARIO } from '../../shared/constants/tipos-de-comentario'
import { hojeEmBrasilia } from '../../shared/rules/calendario'
import { CLASSIFICACOES } from '../../shared/rules/classificar-nota'
import { telefoneValido } from '../../shared/rules/telefone'
import { canalSchema } from '../../shared/http/canal'
import { idNoCorpo, idParams, idSchema } from '../../shared/http/parametros'
import { sugestoesDoComentarioSchema, tipoPerguntaSchema } from '../perguntas/perguntas.schemas'

/**
 * O que a API aceita nos textos do paciente e no motivo: o máximo da faixa de cada configuração, e não o valor de
 * agora, que só diz o que a pesquisa mostra. Assim, quem está com a pesquisa aberta termina, mesmo que o limite baixe
 * no meio.
 */
export const TEXTO_MAXIMO = FAIXAS_DAS_CONFIGURACOES.texto_limite_caracteres.maximo
export const MOTIVO_ATE_A_NOTA = FAIXAS_DAS_CONFIGURACOES.escala_motivo_ate_nota.maximo

export const MENSAGEM_PESQUISA_INDISPONIVEL = 'Esta pesquisa não está disponível.'
export const MENSAGEM_JA_ENVIADA = 'Esta avaliação já foi enviada. Obrigado por responder!'
export const MENSAGEM_NPS = 'Obrigatório, de 0 a 10'
export const MENSAGEM_DATA_FUTURA = 'Informe uma data que não seja futura'
export const MENSAGEM_TURNO = 'Escolha o turno do atendimento'
export const MENSAGEM_ISCA = 'Deixe este campo em branco'
export const MENSAGEM_SEM_RESPOSTA = 'Responda pelo menos uma pergunta ou a nota de 0 a 10'

/** Os problemas de cada item, no campo do item (`itens.0`) ou do valor (`itens.0.valorNumero`). */
export const MENSAGENS_DOS_ITENS = {
  foraDaPesquisa: 'Esta pergunta não faz parte da pesquisa',
  repetida: 'Esta pergunta foi respondida mais de uma vez',
  escala: 'Escolha uma nota de 1 a 5',
  simNao: 'Responda sim ou não',
  opcao: 'Escolha uma das opções',
  texto: (limite: number) => `Escreva a resposta, com até ${limite} caracteres`,
  motivoForaDaNota: (ateNota: number) => `O motivo só vale para as notas de 1 a ${ateNota} dos rostinhos`,
  motivoVazio: 'Escreva o motivo, ou deixe-o de fora',
  motivoLongo: (limite: number) => `O motivo pode ter até ${limite} caracteres`,
} as const

/** As respostas aceitas numa pergunta de sim ou não. */
export const RESPOSTAS_SIM_NAO = ['SIM', 'NAO'] as const

/**
 * O token da avaliação vale por 30 minutos depois da última gravação ("Autenticação e sessão", no plano): cada
 * resposta, a nota e o reenvio estendem o prazo.
 */
export const VALIDADE_DO_TOKEN_MS = 30 * 60 * 1000

/** O filtro de classificação fora dos valores aceitos, na lista de respostas. */
export const MENSAGEM_CLASSIFICACAO = 'Escolha normal, baixa ou baixíssima'

export const classificacaoSchema = z.enum(CLASSIFICACOES, { error: MENSAGEM_CLASSIFICACAO }).meta({
  id: 'Classificacao',
  description:
    'A pior entre a do NPS e a de cada nota de 1 a 5, com os limites das configurações de quando a avaliação nasceu ' +
    '(no padrão, NPS até 6 é baixa e até 2 é baixíssima; nota até 3 é baixa e 1 é baixíssima). Mudar um limite depois ' +
    'não a muda. O front escolhe a próxima tela por ela.',
})

// ---------- GET /publico/setores/:slug/pesquisa ----------

const slugParams = z.object({
  slug: z.string().meta({ description: 'O endereço do setor, de `/s/<slug>` e `/totem/<slug>`.' }),
})

export const abrirPesquisa = { params: slugParams }

export const motivoDaPerguntaSchema = z
  .object({
    ateNota: z
      .number()
      .int()
      .meta({
        description:
          'Até esta nota (incluída), a pesquisa pergunta o motivo, numa caixa de texto que dá para pular. Vem da ' +
          'configuração `escala_motivo_ate_nota`: o front não decide sozinho o que é nota ruim. O envio aceita o ' +
          `motivo até a nota ${MOTIVO_ATE_A_NOTA}, para quem abriu a pesquisa antes de a configuração mudar.`,
        example: 2,
      }),
    sugestoes: z
      .array(z.string())
      .optional()
      .meta({
        description:
          'As frases prontas que quem cadastrou a pergunta escolheu, na ordem, para a pessoa tocar e pôr na caixa ' +
          'do motivo, onde dá para mudá-las. Vazia: sem sugestões. A API sempre a manda.',
        example: ['Esperei muito tempo', 'Faltou informação'],
      }),
  })
  .meta({
    id: 'MotivoDaPergunta',
    description: 'Quando a pesquisa pergunta o motivo da nota, e as frases prontas para responder.',
  })

export const perguntaPublicaSchema = z
  .object({
    id: z.number().int(),
    texto: z.string(),
    tipo: tipoPerguntaSchema,
    opcoes: z.array(z.string()).nullable().meta({
      description: 'As opções da múltipla escolha, na ordem em que aparecem; `null` nos outros tipos.',
    }),
    motivo: motivoDaPerguntaSchema.nullable().optional().meta({
      description:
        'Na escala de 1 a 5, até qual nota perguntar o motivo e as sugestões dele; `null` nos outros tipos.',
    }),
  })
  .meta({ id: 'PerguntaPublica', description: 'Pergunta ativa da pesquisa, como o paciente a vê.' })

export type PerguntaPublica = z.output<typeof perguntaPublicaSchema>

/** Um turno, como a pesquisa o mostra: o mesmo na pesquisa do setor e na geral. */
const turnoDaPesquisaSchema = z.object({
  id: z.number().int(),
  nome: z.string(),
  horaInicio: z.string().meta({ description: 'Início, em HH:mm.', example: '07:00' }),
  horaFim: z.string().meta({
    description: 'Fim, em HH:mm. Menor que o início quando o turno passa da meia-noite.',
    example: '13:00',
  }),
})

const npsTextoSchema = z.string().meta({ description: 'O texto da pergunta de 0 a 10.' })

// Sem descrição própria: com o `.meta()`, o documento repetiria o objeto inteiro no lugar da referência ao
// `SugestoesDoComentario`, e o front perderia o tipo com nome. A descrição do componente explica o campo.
const sugestoesDoComentarioDoSetorSchema = sugestoesDoComentarioSchema.optional()

const textoLimiteCaracteresSchema = z
  .number()
  .int()
  .meta({
    description:
      'Tamanho máximo das respostas em texto, dos motivos e dos comentários, que a tela mostra e aplica. O envio ' +
      `aceita até ${TEXTO_MAXIMO}, o maior valor da configuração, para quem abriu a pesquisa antes de ela mudar.`,
  })

/** Os tempos do totem, das configurações: os mesmos no totem de um setor e no da pesquisa geral. */
const temposDoTotemSchema = z.object({
  reinicioSegundos: z.number().int().meta({ description: 'Espera antes de o totem reiniciar a pesquisa.' }),
  inatividadeSegundos: z
    .number()
    .int()
    .meta({ description: 'Segundos sem toque até o totem perguntar se a pessoa ainda está lá.' }),
})

export const pesquisaPublicaSchema = z
  .object({
    setor: z.object({
      nome: z.string(),
      slug: z.string(),
      sugestoesDoComentario: sugestoesDoComentarioDoSetorSchema,
    }),
    perguntas: z.array(perguntaPublicaSchema).meta({ description: 'Só as ativas, na ordem da pesquisa.' }),
    turnos: z
      .array(turnoDaPesquisaSchema)
      .meta({ description: 'Todos os turnos, na ordem definida. O totem usa o do horário atual.' }),
    npsTexto: npsTextoSchema,
    textoLimiteCaracteres: textoLimiteCaracteresSchema,
    totem: temposDoTotemSchema,
  })
  .meta({
    id: 'PesquisaPublica',
    description:
      'O que a tela da pesquisa precisa, lido do cadastro e das configurações. Os limites de nota baixa não ' +
      'vêm: a classificação é da API.',
  })

export type PesquisaPublica = z.output<typeof pesquisaPublicaSchema>

// ---------- GET /publico/pesquisa ----------

export const setorDaPesquisaSchema = z
  .object({
    nome: z.string(),
    slug: z.string().meta({ description: 'O endereço do setor, que identifica o setor no envio.' }),
    descricao: z.string().nullable().meta({
      description: 'O que o setor atende, para a pessoa reconhecer por onde passou; `null` quando não há.',
    }),
    perguntas: z
      .array(perguntaPublicaSchema)
      .meta({ description: 'Só as ativas, na ordem da pesquisa do setor. Pode ser vazia.' }),
    sugestoesDoComentario: sugestoesDoComentarioDoSetorSchema,
  })
  .meta({
    id: 'SetorDaPesquisa',
    description: 'Um setor que a pessoa pode escolher na pesquisa geral, com as perguntas dele.',
  })

export const pesquisaGeralSchema = z
  .object({
    setores: z
      .array(setorDaPesquisaSchema)
      .meta({ description: 'Os setores ativos, em ordem alfabética. Vazia quando nenhum está ativo.' }),
    turnos: z
      .array(turnoDaPesquisaSchema)
      .meta({ description: 'Todos os turnos, na ordem definida. O totem usa o do horário atual.' }),
    npsTexto: npsTextoSchema,
    textoLimiteCaracteres: textoLimiteCaracteresSchema,
    totem: temposDoTotemSchema.optional().meta({
      description: 'Os tempos do totem, os mesmos da pesquisa do setor. A API sempre os manda.',
    }),
  })
  .meta({
    id: 'PesquisaGeral',
    description:
      'A pesquisa do link geral (`/avaliar`) e do totem geral (`/totem`): a pessoa escolhe um ou mais setores ' +
      'e responde só as perguntas deles. Os limites de nota baixa não vêm: a classificação é da API.',
  })

export type PesquisaGeral = z.output<typeof pesquisaGeralSchema>

// ---------- POST /publico/setores/:slug/respostas ----------

const itemEnvioSchema = z
  .object({
    perguntaId: idNoCorpo(MENSAGENS_DOS_ITENS.foraDaPesquisa).meta({ example: 12 }),
    valorNumero: z.number().optional().meta({
      description: 'Na escala de 1 a 5: a nota, inteira, de 1 a 5.',
      example: 4,
    }),
    valorTexto: z
      .string()
      .optional()
      .meta({
        description:
          'No sim ou não, `SIM` ou `NAO`; na múltipla escolha, uma das opções, como veio na pesquisa; no texto ' +
          'livre, a resposta, não vazia e dentro do `textoLimiteCaracteres` (os espaços das pontas saem). A API ' +
          `recusa o texto com mais de ${TEXTO_MAXIMO} caracteres.`,
      }),
    motivo: z
      .string()
      .optional()
      .meta({
        description:
          'Só na escala de 1 a 5, com a nota até o `motivo.ateNota` da pergunta: o que não foi bom, não vazio e ' +
          'dentro do `textoLimiteCaracteres` (os espaços das pontas saem). Opcional: a pessoa pode pular. A API ' +
          `recusa o motivo na nota acima de ${MOTIVO_ATE_A_NOTA} e o com mais de ${TEXTO_MAXIMO} caracteres.`,
        example: 'Esperei muito para ser chamado.',
      }),
  })
  .meta({ id: 'ItemEnvio', description: 'A resposta de uma pergunta. A pergunta pulada não vem.' })

// Os campos do envio, iguais no envio de um setor e no da pesquisa geral.

const chaveIdempotenciaSchema = z.uuid('Chave de envio inválida').meta({
  description:
    'UUID criado pelo front a cada avaliação e repetido em cada nova tentativa do mesmo envio. A mesma ' +
    'chave devolve a avaliação já gravada, sem criar outra.',
  example: '4b7e0c1a-9d2f-4c11-8a35-1f0e6b2d7c90',
})

const dataAtendimentoSchema = z.iso
  .date({ error: 'Informe a data do atendimento' })
  .refine((data) => data <= hojeEmBrasilia(), MENSAGEM_DATA_FUTURA)
  .meta({
    description: 'O dia do atendimento, em AAAA-MM-DD; não pode ser depois de hoje no horário de Brasília.',
    example: '2026-11-10',
  })

const turnoIdSchema = idNoCorpo(MENSAGEM_TURNO).meta({ example: 1 })

const itensSchema = z.array(itemEnvioSchema).default([]).meta({
  description:
    'Uma resposta por pergunta ativa do setor, no máximo; as puladas não vêm, e a lista pode ser vazia.',
})

const npsSchema = z
  .number({ error: MENSAGEM_NPS })
  .int(MENSAGEM_NPS)
  .min(0, MENSAGEM_NPS)
  .max(10, MENSAGEM_NPS)
  .meta({ description: 'A nota de 0 a 10, obrigatória.', example: 6 })

const chaveDaPesquisaGeralSchema = z
  .uuid('Chave da pesquisa geral inválida')
  .optional()
  .meta({
    description:
      'Só na pesquisa geral: um UUID que o front cria quando a pessoa começa e repete na criação da avaliação de ' +
      'cada setor e no envio da nota. Com ele, a pesquisa geral conta uma vez só no limite de envios por IP.',
    example: '0c5d8f3e-2b71-4a96-9e08-7d1f4a6c3b25',
  })

const iscaSchema = z
  .string()
  .max(0, MENSAGEM_ISCA)
  .optional()
  .meta({
    description:
      'Campo isca: o formulário o mantém invisível para pessoas (fora da tela, com `tabindex="-1"` e ' +
      '`autocomplete="off"`) e o envia vazio, ou não o envia. Preenchido, o envio é recusado e nada é gravado.',
  })

const envioRespostaBody = z
  .object({
    chaveIdempotencia: chaveIdempotenciaSchema,
    canal: canalSchema,
    dataAtendimento: dataAtendimentoSchema,
    turnoId: turnoIdSchema,
    itens: itensSchema,
    nps: npsSchema.optional().meta({
      description:
        'A nota de 0 a 10, que conclui a avaliação. Sem ela, a avaliação fica aberta: as próximas respostas vão ' +
        'pelo token, e a nota, pelo `PUT /publico/respostas/{id}/nps`.',
      example: 6,
    }),
    chaveDaPesquisaGeral: chaveDaPesquisaGeralSchema,
    site: iscaSchema,
  })
  .refine(({ itens, nps }) => itens.length > 0 || nps !== undefined, {
    message: MENSAGEM_SEM_RESPOSTA,
    path: ['itens'],
  })
  .meta({
    id: 'EnvioResposta',
    description:
      'A criação da avaliação, na primeira resposta, ou o envio com tudo de uma vez: as respostas dadas e, se a ' +
      'pessoa chegou a ela, a nota de 0 a 10. Avaliação sem resposta nenhuma não existe.',
  })

export const enviarResposta = { params: slugParams, body: envioRespostaBody }

export type EnvioResposta = z.output<typeof envioRespostaBody>

const tokenComplementoSchema = z.string().meta({
  description:
    'O token da avaliação, no cabeçalho `X-Complemento-Token`: grava as próximas respostas, a nota de 0 a 10 e, ' +
    'depois dela, o comentário e o telefone, uma vez só. Um reenvio com a mesma chave recebe outro, que ' +
    'substitui este.',
})

const expiraEmSchema = z.iso
  .datetime()
  .meta({ description: 'Até quando o token vale: 30 minutos depois da última gravação.' })

const concluidaNoContratoSchema = z
  .boolean()
  .optional()
  .meta({
    description:
      'A avaliação tem a nota de 0 a 10: as respostas não mudam mais, e falta só o complemento. A API sempre o ' +
      'manda; é opcional no contrato só para não quebrar quem já usava a resposta.',
  })

export const respostaCriadaSchema = z
  .object({
    id: z.number().int(),
    classificacao: classificacaoSchema,
    concluida: concluidaNoContratoSchema,
    tokenComplemento: tokenComplementoSchema,
    expiraEm: expiraEmSchema,
  })
  .meta({
    id: 'RespostaCriada',
    description: 'A avaliação gravada, com a classificação pelo que ela tem até aqui.',
  })

export type RespostaCriada = z.output<typeof respostaCriadaSchema>

// ---------- POST /publico/respostas ----------

/** Setores num envio da pesquisa geral: folga para o hospital inteiro e um teto para o trabalho de um pedido. */
export const MAXIMO_DE_SETORES_NO_ENVIO = 20

/** Os problemas dos setores do envio geral, no campo `setores` ou no do setor (`setores.1.slug`). */
export const MENSAGENS_DO_ENVIO_GERAL = {
  setores: 'Escolha pelo menos um setor',
  muitosSetores: `Escolha no máximo ${MAXIMO_DE_SETORES_NO_ENVIO} setores`,
  setor: 'Escolha um setor da pesquisa',
  setorRepetido: 'Este setor foi escolhido mais de uma vez',
  chaveRepetida: 'Use uma chave de envio diferente em cada setor',
  setorIndisponivel: 'Este setor não está recebendo avaliações agora',
} as const

const envioDoSetorSchema = z
  .object({
    slug: z
      .string({ error: MENSAGENS_DO_ENVIO_GERAL.setor })
      .min(1, MENSAGENS_DO_ENVIO_GERAL.setor)
      .meta({ description: 'O `slug` de um setor ativo, como veio na pesquisa geral.', example: 'raio-x' }),
    chaveIdempotencia: chaveIdempotenciaSchema,
    itens: itensSchema,
  })
  .meta({ id: 'EnvioDoSetor', description: 'As respostas de um setor escolhido, com a chave de envio dele.' })

const envioGeralBody = z
  .object({
    canal: canalSchema,
    dataAtendimento: dataAtendimentoSchema,
    turnoId: turnoIdSchema,
    nps: npsSchema,
    chaveDaPesquisaGeral: chaveDaPesquisaGeralSchema,
    site: iscaSchema,
    setores: z
      .array(envioDoSetorSchema, { error: MENSAGENS_DO_ENVIO_GERAL.setores })
      .min(1, MENSAGENS_DO_ENVIO_GERAL.setores)
      .max(MAXIMO_DE_SETORES_NO_ENVIO, MENSAGENS_DO_ENVIO_GERAL.muitosSetores)
      .superRefine((setores, ctx) => {
        // No Zod 4, a regra roda mesmo com um setor mal formado: só compara o que veio como texto.
        const slugs = new Set<string>()
        const chaves = new Set<string>()
        for (const [indice, { slug, chaveIdempotencia }] of setores.entries()) {
          if (typeof slug === 'string' && slugs.has(slug)) {
            ctx.addIssue({
              code: 'custom',
              path: [indice, 'slug'],
              message: MENSAGENS_DO_ENVIO_GERAL.setorRepetido,
            })
          }
          if (typeof chaveIdempotencia === 'string' && chaves.has(chaveIdempotencia)) {
            ctx.addIssue({
              code: 'custom',
              path: [indice, 'chaveIdempotencia'],
              message: MENSAGENS_DO_ENVIO_GERAL.chaveRepetida,
            })
          }
          slugs.add(slug)
          chaves.add(chaveIdempotencia)
        }
      })
      .meta({
        description:
          `De 1 a ${MAXIMO_DE_SETORES_NO_ENVIO} setores, sem repetir o setor nem a chave, na ordem em que a ` +
          'pessoa os escolheu. Cada um vira uma avaliação, com a nota, a data e o turno do envio; o setor ' +
          'cuja avaliação já nasceu, na primeira resposta dele, vai com a mesma chave daquela criação.',
      }),
  })
  .meta({
    id: 'EnvioGeral',
    description:
      'A nota de 0 a 10 da pesquisa geral, que vale para todos os setores escolhidos, com as respostas de cada ' +
      'um. Conclui as avaliações que já nasceram e cria as dos setores sem resposta.',
  })

export const enviarRespostasGerais = { body: envioGeralBody }

export type EnvioGeral = z.output<typeof envioGeralBody>

export const respostaCriadaDoSetorSchema = z
  .object({
    slug: z.string().meta({ description: 'O setor desta avaliação, como veio no envio.' }),
    id: z.number().int(),
    classificacao: classificacaoSchema,
    concluida: concluidaNoContratoSchema,
    tokenComplemento: tokenComplementoSchema,
    expiraEm: expiraEmSchema,
  })
  .meta({
    id: 'RespostaCriadaDoSetor',
    description:
      'A avaliação gravada num dos setores do envio geral, com a classificação pelas notas daquele setor.',
  })

export type RespostaCriadaDoSetor = z.output<typeof respostaCriadaDoSetorSchema>

// ---------- PUT e DELETE /publico/respostas/:id/itens/:perguntaId e PUT /publico/respostas/:id/nps ----------

/**
 * O cabeçalho que leva o token da avaliação, devolvido na criação. O nome vem de quando o token só servia ao
 * complemento.
 */
export const CABECALHO_DO_COMPLEMENTO = 'X-Complemento-Token'

/** O 401 das respostas e da nota, para o token que falta, é de outra avaliação, venceu ou já foi usado. */
export const MENSAGEM_PRAZO_DA_AVALIACAO = 'O prazo para responder esta avaliação terminou.'

const respostaDaPerguntaParams = z.object({
  id: idSchema.meta({ description: 'A avaliação, o `id` devolvido na criação.', example: 845 }),
  perguntaId: idSchema.meta({ description: 'Uma pergunta ativa do setor da avaliação.', example: 12 }),
})

const respostaDaPerguntaBody = itemEnvioSchema.omit({ perguntaId: true }).meta({
  id: 'RespostaDaPergunta',
  description: 'A resposta de uma pergunta, gravada na hora, com as mesmas regras de valor do envio.',
  example: { valorNumero: 2, motivo: 'Esperei muito para ser chamado.' },
})

export const gravarRespostaDaPergunta = { params: respostaDaPerguntaParams, body: respostaDaPerguntaBody }

export type RespostaDaPergunta = z.output<typeof respostaDaPerguntaBody>

export const apagarRespostaDaPergunta = { params: respostaDaPerguntaParams }

const notaBody = z
  .object({ nps: npsSchema })
  .meta({ id: 'NotaDaAvaliacao', description: 'A nota de 0 a 10, que conclui a avaliação.' })

export const gravarNota = { params: idParams, body: notaBody }

export const avaliacaoGravadaSchema = z
  .object({
    id: z.number().int(),
    classificacao: classificacaoSchema,
    concluida: z.boolean().meta({
      description: 'A avaliação tem a nota de 0 a 10: as respostas não mudam mais, e falta só o complemento.',
    }),
    expiraEm: expiraEmSchema,
  })
  .meta({
    id: 'AvaliacaoGravada',
    description:
      'A avaliação depois de uma gravação, com a classificação refeita pelo que ela tem e o novo prazo do ' +
      'token, que continua o mesmo.',
  })

export type AvaliacaoGravada = z.output<typeof avaliacaoGravadaSchema>

// ---------- POST /publico/respostas/:id/complemento ----------

/** O 401 do complemento, para o token que falta, é de outra avaliação, venceu ou já foi usado. */
export const MENSAGEM_PRAZO_DO_COMPLEMENTO = 'O prazo para complementar esta avaliação terminou.'

/** O 409 do complemento antes da nota de 0 a 10: o comentário e o telefone vêm depois dela. */
export const MENSAGEM_NOTA_ANTES_DO_COMPLEMENTO =
  'Responda a nota de 0 a 10 antes do comentário e do telefone.'

/** Os problemas do complemento, no campo do corpo (`comentario.texto`, `contato.telefone`). */
export const MENSAGENS_DO_COMPLEMENTO = {
  vazio: 'Envie o comentário, o telefone ou os dois',
  tipo: 'Escolha o tipo do comentário',
  texto: 'Escreva o comentário',
  textoLongo: (limite: number) => `O comentário pode ter até ${limite} caracteres`,
  telefone: 'Informe o telefone com DDD, como (51) 99999-0000',
  consentimento: 'O consentimento é obrigatório para guardar o telefone',
} as const

export const tipoComentarioSchema = z
  .enum(TIPOS_DE_COMENTARIO, { error: MENSAGENS_DO_COMPLEMENTO.tipo })
  .meta({ id: 'TipoComentario' })

const comentarioSchema = z.object({
  tipo: tipoComentarioSchema,
  texto: z
    .string({ error: MENSAGENS_DO_COMPLEMENTO.texto })
    .trim()
    .min(1, MENSAGENS_DO_COMPLEMENTO.texto)
    .max(TEXTO_MAXIMO, MENSAGENS_DO_COMPLEMENTO.textoLongo(TEXTO_MAXIMO))
    .meta({
      description:
        'O que aconteceu, o elogio ou a sugestão: não vazio e até o `textoLimiteCaracteres` da pesquisa (os ' +
        `espaços das pontas saem). A API recusa o texto com mais de ${TEXTO_MAXIMO} caracteres.`,
      example: 'Esperei muito na triagem.',
    }),
})

const contatoSchema = z.object({
  // A mensagem é sempre a mesma e nunca repete o que veio: o telefone não aparece em erro nem no log.
  telefone: z
    .string({ error: MENSAGENS_DO_COMPLEMENTO.telefone })
    .refine(telefoneValido, MENSAGENS_DO_COMPLEMENTO.telefone)
    .meta({
      description:
        'Com DDD, de 10 ou 11 dígitos, com ou sem a máscara (espaços, parênteses, hífen e ponto). É gravado ' +
        'cifrado, só com os dígitos.',
      example: '(51) 99999-0000',
    }),
  consentimento: z.literal(true, { error: MENSAGENS_DO_COMPLEMENTO.consentimento }).meta({
    description: 'A pessoa autorizou o hospital a guardar o telefone e ligar. Sempre `true`.',
  }),
})

const complementoBody = z
  .object({
    comentario: comentarioSchema.optional().meta({ description: 'O comentário, se a pessoa escreveu.' }),
    contato: contatoSchema.optional().meta({
      description:
        'O pedido de retorno, se a pessoa deixou o telefone. A pesquisa pela web o oferece a todos, no fim; o ' +
        'totem, só na avaliação baixa.',
    }),
  })
  .refine(
    ({ comentario, contato }) => comentario !== undefined || contato !== undefined,
    MENSAGENS_DO_COMPLEMENTO.vazio,
  )
  .meta({
    id: 'Complemento',
    description: 'O que o paciente anexa à avaliação depois do envio: o comentário, o telefone ou os dois.',
    example: {
      comentario: { tipo: 'RECLAMACAO', texto: 'Esperei muito na triagem.' },
      contato: { telefone: '(51) 99999-0000', consentimento: true },
    },
  })

export const complementarResposta = { params: idParams, body: complementoBody }

export type Complemento = z.output<typeof complementoBody>
