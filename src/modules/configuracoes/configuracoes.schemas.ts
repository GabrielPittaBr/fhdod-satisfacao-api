import { z } from 'zod'
import {
  CONFIGURACOES_PADRAO,
  FAIXAS_DAS_CONFIGURACOES,
  type ChaveComFaixa,
  type Configuracoes,
} from '../../shared/constants/configuracoes'

// As configurações que o Super Admin muda pelo painel, em seções com os nomes do contrato. As faixas e os padrões vêm
// de `src/shared/constants/configuracoes.ts`: nada aqui repete um número.

type ChavesDaSecao = Record<string, ChaveComFaixa>

/** A chave da tabela `configuracoes` de cada tempo do totem. */
export const CHAVES_DO_TOTEM = {
  reinicioSegundos: 'totem_reinicio_segundos',
  inatividadeSegundos: 'totem_inatividade_segundos',
} as const satisfies ChavesDaSecao

/** A de cada limite de nota e a do motivo. */
export const CHAVES_DAS_NOTAS = {
  npsLimiteBaixa: 'nps_limite_baixa',
  npsLimiteBaixissima: 'nps_limite_baixissima',
  escalaLimiteBaixa: 'escala_limite_baixa',
  escalaLimiteBaixissima: 'escala_limite_baixissima',
  escalaMotivoAteNota: 'escala_motivo_ate_nota',
} as const satisfies ChavesDaSecao

/** A do tamanho dos textos. */
export const CHAVES_DOS_TEXTOS = {
  limiteCaracteres: 'texto_limite_caracteres',
} as const satisfies ChavesDaSecao

export const MENSAGEM_NADA_PARA_MUDAR = 'Mande pelo menos uma configuração para mudar'

/** Vale para tudo o que não serve: fora da faixa, quebrado, em texto ou vazio. */
export function mensagemDaFaixa(chave: ChaveComFaixa, unidade?: 'segundos' | 'caracteres'): string {
  const { minimo, maximo } = FAIXAS_DAS_CONFIGURACOES[chave]
  return `Use um número inteiro${unidade ? ` de ${unidade}` : ''}, de ${minimo} a ${maximo}`
}

/** A baixíssima tem de ficar abaixo da baixa: a mensagem vai no campo que veio no pedido, com o valor do outro. */
export const MENSAGENS_DA_ORDEM = {
  baixa: (baixissima: number) => `Use um número maior que o limite da nota baixíssima (${baixissima})`,
  baixissima: (baixa: number) => `Use um número menor que o limite da nota baixa (${baixa})`,
} as const

/**
 * O aviso das configurações que mexem nas avaliações, no contrato. A tela do painel mostra o dela, em destaque, antes
 * de a pessoa mudar qualquer uma.
 */
export const AVISO_DAS_NOTAS_E_DOS_TEXTOS =
  '**ATENÇÃO: não é recomendado mudar `notas` nem `textos`. Só mude com certeza do que está fazendo.** Um limite de ' +
  'nota novo vale só para as avaliações novas, e as de antes não mudam: o número de notas baixas de antes e de depois ' +
  'deixa de ser comparável, e voltar ao valor antigo não desfaz as avaliações feitas nesse meio-tempo. No totem, o ' +
  'telefone só é pedido na avaliação baixa: subir um limite pede esse dado pessoal a mais gente. A tela mostra este ' +
  'aviso em destaque.'

// ---------- GET /configuracoes ----------

export const configuracaoNumericaSchema = z
  .object({
    valor: z.number().int().meta({ description: 'O que vale agora.' }),
    padrao: z.number().int().meta({ description: 'O que vale enquanto ninguém muda.' }),
    minimo: z.number().int().meta({ description: 'O menor valor aceito.' }),
    maximo: z.number().int().meta({ description: 'O maior valor aceito.' }),
  })
  .meta({
    id: 'ConfiguracaoNumerica',
    description:
      'Um número das configurações, com o padrão e a faixa aceita (as duas pontas valem), para a tela mostrá-los ' +
      'sem repeti-los no código.',
  })

export type ConfiguracaoNumerica = z.output<typeof configuracaoNumericaSchema>

// Os campos usam o `ConfiguracaoNumerica` sem outro `.meta()`, que o tiraria do contrato como tipo: o que cada um
// quer dizer fica na descrição da seção. As seções do ticket 35 entraram como opcionais, como todo campo novo.
export const configuracoesSchema = z
  .object({
    totem: z
      .object({
        reinicioSegundos: configuracaoNumericaSchema,
        inatividadeSegundos: configuracaoNumericaSchema,
      })
      .meta({
        description:
          'Os tempos do totem, em segundos, os mesmos em todos os aparelhos. `reinicioSegundos`: quanto o ' +
          'agradecimento fica na tela antes de a pesquisa recomeçar. `inatividadeSegundos`: quanto tempo sem toque ' +
          'até o totem perguntar se a pessoa ainda está lá.',
      }),
    notas: z
      .object({
        npsLimiteBaixa: configuracaoNumericaSchema,
        npsLimiteBaixissima: configuracaoNumericaSchema,
        escalaLimiteBaixa: configuracaoNumericaSchema,
        escalaLimiteBaixissima: configuracaoNumericaSchema,
        escalaMotivoAteNota: configuracaoNumericaSchema,
      })
      .optional()
      .meta({
        description:
          `${AVISO_DAS_NOTAS_E_DOS_TEXTOS} Até que nota (incluída) uma avaliação é baixa ou baixíssima: ` +
          '`npsLimiteBaixa` e `npsLimiteBaixissima`, na pergunta de 0 a 10; `escalaLimiteBaixa` e ' +
          '`escalaLimiteBaixissima`, nas de 1 a 5. A baixíssima fica sempre abaixo da baixa, além da faixa de cada ' +
          'uma. `escalaMotivoAteNota`: até que nota de 1 a 5 a pesquisa pergunta o que não foi bom; não muda a ' +
          'classificação. A API sempre a manda.',
      }),
    textos: z
      .object({ limiteCaracteres: configuracaoNumericaSchema })
      .optional()
      .meta({
        description:
          'O aviso de `notas` vale aqui também: não é recomendado mudar. `limiteCaracteres`: o tamanho máximo do ' +
          'comentário, do motivo e da resposta em texto, que a pesquisa mostra e aplica. A API sempre a manda.',
      }),
  })
  .meta({ id: 'Configuracoes', description: 'As configurações que mudam pelo painel.' })

export type ConfiguracoesDoPainel = z.output<typeof configuracoesSchema>

/** As configurações no formato do contrato: cada número com o padrão e a faixa dele. */
export function paraOPainel(configuracoes: Configuracoes): ConfiguracoesDoPainel {
  const secao = <Chaves extends ChavesDaSecao>(chaves: Chaves) =>
    Object.fromEntries(
      Object.entries(chaves).map(([campo, chave]) => [
        campo,
        {
          valor: configuracoes[chave],
          padrao: CONFIGURACOES_PADRAO[chave],
          ...FAIXAS_DAS_CONFIGURACOES[chave],
        },
      ]),
    ) as Record<keyof Chaves, ConfiguracaoNumerica>
  return {
    totem: secao(CHAVES_DO_TOTEM),
    notas: secao(CHAVES_DAS_NOTAS),
    textos: secao(CHAVES_DOS_TEXTOS),
  }
}

// ---------- GET /configuracoes/limites-de-nota ----------

const limite = (description: string, chave: ChaveComFaixa) =>
  z.number().int().meta({ description, example: CONFIGURACOES_PADRAO[chave] })

export const limitesDeNotaSchema = z
  .object({
    npsLimiteBaixa: limite('A nota de 0 a 10 até este valor é baixa.', CHAVES_DAS_NOTAS.npsLimiteBaixa),
    npsLimiteBaixissima: limite(
      'A nota de 0 a 10 até este valor é baixíssima.',
      CHAVES_DAS_NOTAS.npsLimiteBaixissima,
    ),
    escalaLimiteBaixa: limite('A nota de 1 a 5 até este valor é baixa.', CHAVES_DAS_NOTAS.escalaLimiteBaixa),
    escalaLimiteBaixissima: limite(
      'A nota de 1 a 5 até este valor é baixíssima.',
      CHAVES_DAS_NOTAS.escalaLimiteBaixissima,
    ),
  })
  .meta({
    id: 'LimitesDeNota',
    description:
      'Os limites de nota de agora, os das avaliações que nascem hoje. Uma avaliação mais antiga pode ter nascido com ' +
      'outros: a classificação dela vem pronta da API.',
  })

export type LimitesDeNotaDoPainel = z.output<typeof limitesDeNotaSchema>

// ---------- PATCH /configuracoes ----------

/** Um nome que não existe dá 400, em vez de a API responder 200 sem ter mudado nada. */
function campoDesconhecido(problema: z.core.$ZodRawIssue): string | undefined {
  if (problema.code !== 'unrecognized_keys') return undefined
  return `Configuração desconhecida: ${problema.keys.join(', ')}`
}

function numero(chave: ChaveComFaixa, description: string, unidade?: 'segundos' | 'caracteres') {
  const { minimo, maximo } = FAIXAS_DAS_CONFIGURACOES[chave]
  const mensagem = mensagemDaFaixa(chave, unidade)
  return z
    .number({ error: mensagem })
    .int(mensagem)
    .min(minimo, mensagem)
    .max(maximo, mensagem)
    .optional()
    .meta({ description: `${description} Sem o campo, não muda.`, example: CONFIGURACOES_PADRAO[chave] })
}

const temAlgo = (secao: object) => Object.keys(secao).length > 0

export const mudarConfiguracoes = {
  body: z
    .strictObject(
      {
        totem: z
          .strictObject(
            {
              reinicioSegundos: numero(
                CHAVES_DO_TOTEM.reinicioSegundos,
                'Quantos segundos o agradecimento fica na tela do totem.',
                'segundos',
              ),
              inatividadeSegundos: numero(
                CHAVES_DO_TOTEM.inatividadeSegundos,
                'Quantos segundos sem toque até o "Ainda está aí?".',
                'segundos',
              ),
            },
            { error: campoDesconhecido },
          )
          .refine(temAlgo, MENSAGEM_NADA_PARA_MUDAR)
          .optional()
          .meta({ description: 'Só os tempos que mudam, pelo menos um.' }),
        notas: z
          .strictObject(
            {
              npsLimiteBaixa: numero(
                CHAVES_DAS_NOTAS.npsLimiteBaixa,
                'A nota de 0 a 10 até este valor é baixa. Maior que o `npsLimiteBaixissima`.',
              ),
              npsLimiteBaixissima: numero(
                CHAVES_DAS_NOTAS.npsLimiteBaixissima,
                'A nota de 0 a 10 até este valor é baixíssima. Menor que o `npsLimiteBaixa`.',
              ),
              escalaLimiteBaixa: numero(
                CHAVES_DAS_NOTAS.escalaLimiteBaixa,
                'A nota de 1 a 5 até este valor é baixa. Maior que o `escalaLimiteBaixissima`.',
              ),
              escalaLimiteBaixissima: numero(
                CHAVES_DAS_NOTAS.escalaLimiteBaixissima,
                'A nota de 1 a 5 até este valor é baixíssima. Menor que o `escalaLimiteBaixa`.',
              ),
              escalaMotivoAteNota: numero(
                CHAVES_DAS_NOTAS.escalaMotivoAteNota,
                'A nota de 1 a 5 até este valor faz a pesquisa perguntar o que não foi bom.',
              ),
            },
            { error: campoDesconhecido },
          )
          .refine(temAlgo, MENSAGEM_NADA_PARA_MUDAR)
          .optional()
          .meta({ description: `${AVISO_DAS_NOTAS_E_DOS_TEXTOS} Só o que muda, pelo menos um.` }),
        textos: z
          .strictObject(
            {
              limiteCaracteres: numero(
                CHAVES_DOS_TEXTOS.limiteCaracteres,
                'O tamanho máximo do comentário, do motivo e da resposta em texto.',
                'caracteres',
              ),
            },
            { error: campoDesconhecido },
          )
          .refine(temAlgo, MENSAGEM_NADA_PARA_MUDAR)
          .optional()
          .meta({ description: 'O aviso de `notas` vale aqui também: não é recomendado mudar.' }),
      },
      { error: campoDesconhecido },
    )
    .refine(temAlgo, MENSAGEM_NADA_PARA_MUDAR)
    .meta({ example: { totem: { reinicioSegundos: 12 } } }),
}

export type MudancaDasConfiguracoes = z.output<typeof mudarConfiguracoes.body>
