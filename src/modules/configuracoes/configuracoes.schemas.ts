import { z } from 'zod'
import {
  CONFIGURACOES_PADRAO,
  FAIXAS_DAS_CONFIGURACOES,
  type ChaveComFaixa,
  type Configuracoes,
} from '../../shared/constants/configuracoes'

// As configurações que o Super Admin muda pelo painel, em seções com os nomes do contrato. As faixas e os padrões vêm
// de `src/shared/constants/configuracoes.ts`: nada aqui repete um número.

/** A chave da tabela `configuracoes` de cada tempo do totem. */
export const CHAVES_DO_TOTEM = {
  reinicioSegundos: 'totem_reinicio_segundos',
  inatividadeSegundos: 'totem_inatividade_segundos',
} as const satisfies Record<string, ChaveComFaixa>

export const MENSAGEM_NADA_PARA_MUDAR = 'Mande pelo menos uma configuração para mudar'

/** Vale para tudo o que não serve: fora da faixa, quebrado, em texto ou vazio. */
export function mensagemDaFaixaEmSegundos(chave: ChaveComFaixa): string {
  const { minimo, maximo } = FAIXAS_DAS_CONFIGURACOES[chave]
  return `Use um número inteiro de segundos, de ${minimo} a ${maximo}`
}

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
// quer dizer fica na descrição da seção.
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
  })
  .meta({ id: 'Configuracoes', description: 'As configurações que mudam pelo painel.' })

export type ConfiguracoesDoPainel = z.output<typeof configuracoesSchema>

/** As configurações no formato do contrato: cada número com o padrão e a faixa dele. */
export function paraOPainel(configuracoes: Configuracoes): ConfiguracoesDoPainel {
  const numero = (chave: ChaveComFaixa): ConfiguracaoNumerica => ({
    valor: configuracoes[chave],
    padrao: CONFIGURACOES_PADRAO[chave],
    ...FAIXAS_DAS_CONFIGURACOES[chave],
  })
  return {
    totem: {
      reinicioSegundos: numero(CHAVES_DO_TOTEM.reinicioSegundos),
      inatividadeSegundos: numero(CHAVES_DO_TOTEM.inatividadeSegundos),
    },
  }
}

// ---------- PATCH /configuracoes ----------

/** Um nome que não existe dá 400, em vez de a API responder 200 sem ter mudado nada. */
function campoDesconhecido(problema: z.core.$ZodRawIssue): string | undefined {
  if (problema.code !== 'unrecognized_keys') return undefined
  return `Configuração desconhecida: ${problema.keys.join(', ')}`
}

function segundos(chave: ChaveComFaixa, description: string) {
  const { minimo, maximo } = FAIXAS_DAS_CONFIGURACOES[chave]
  const mensagem = mensagemDaFaixaEmSegundos(chave)
  return z
    .number({ error: mensagem })
    .int(mensagem)
    .min(minimo, mensagem)
    .max(maximo, mensagem)
    .optional()
    .meta({ description, example: CONFIGURACOES_PADRAO[chave] })
}

export const mudarConfiguracoes = {
  body: z
    .strictObject(
      {
        totem: z
          .strictObject(
            {
              reinicioSegundos: segundos(
                CHAVES_DO_TOTEM.reinicioSegundos,
                'Quantos segundos o agradecimento fica na tela do totem. Sem o campo, não muda.',
              ),
              inatividadeSegundos: segundos(
                CHAVES_DO_TOTEM.inatividadeSegundos,
                'Quantos segundos sem toque até o "Ainda está aí?". Sem o campo, não muda.',
              ),
            },
            { error: campoDesconhecido },
          )
          .refine((totem) => Object.keys(totem).length > 0, MENSAGEM_NADA_PARA_MUDAR)
          .meta({ description: 'Só os tempos que mudam, pelo menos um.' }),
      },
      { error: campoDesconhecido },
    )
    .meta({ example: { totem: { reinicioSegundos: 12 } } }),
}

export type MudancaDasConfiguracoes = z.output<typeof mudarConfiguracoes.body>
