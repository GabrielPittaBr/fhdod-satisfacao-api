import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { CONFIGURACOES_PADRAO } from '../../shared/constants/configuracoes'
import { documentarRota, EXIGE_LOGIN, respostaJson } from '../../shared/http/documentacao'
import { envelope } from '../../shared/http/respond'
import {
  AVISO_DAS_NOTAS_E_DOS_TEXTOS,
  CHAVES_DO_TOTEM,
  configuracoesSchema,
  limitesDeNotaSchema,
  mensagemDaFaixa,
  MENSAGENS_DA_ORDEM,
  mudarConfiguracoes,
  paraOPainel,
} from './configuracoes.schemas'

const TAGS = ['Configurações']

const SO_O_SUPER_ADMIN = {
  codigo: 'SEM_PERMISSAO',
  quando: 'sem a permissão `configuracoes:gerenciar` (só o Super Admin a tem) ou com a senha provisória.',
} as const

export function documentarConfiguracoes(registry: OpenAPIRegistry) {
  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/configuracoes',
    tags: TAGS,
    summary: 'Configurações que mudam pelo painel',
    description:
      'Os tempos do totem, os limites de nota, até que nota perguntar o motivo e o tamanho dos textos, cada um com o ' +
      'valor de agora, o padrão e a faixa aceita. Enquanto ninguém os muda, o valor é o padrão. A pergunta de 0 a 10 ' +
      'e as sugestões do comentário têm as próprias rotas, em Perguntas.',
    security: EXIGE_LOGIN,
    respostas: {
      200: respostaJson('As configurações.', envelope(configuracoesSchema), {
        data: paraOPainel(CONFIGURACOES_PADRAO),
      }),
    },
    erros: ['NAO_AUTENTICADO', SO_O_SUPER_ADMIN],
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/configuracoes/limites-de-nota',
    tags: TAGS,
    summary: 'Limites de nota baixa e baixíssima',
    description:
      'Só os quatro limites de agora, para a Ajuda do painel explicar o que é nota baixa a quem vê o dashboard (os ' +
      'quatro perfis). As outras configurações, com o padrão e as faixas, ficam no `GET /configuracoes`, do Super Admin.',
    security: EXIGE_LOGIN,
    respostas: {
      200: respostaJson('Os limites de nota.', envelope(limitesDeNotaSchema), {
        data: {
          npsLimiteBaixa: CONFIGURACOES_PADRAO.nps_limite_baixa,
          npsLimiteBaixissima: CONFIGURACOES_PADRAO.nps_limite_baixissima,
          escalaLimiteBaixa: CONFIGURACOES_PADRAO.escala_limite_baixa,
          escalaLimiteBaixissima: CONFIGURACOES_PADRAO.escala_limite_baixissima,
        },
      }),
    },
    erros: [
      'NAO_AUTENTICADO',
      { codigo: 'SEM_PERMISSAO', quando: 'sem a permissão `dashboard:ver` ou com a senha provisória.' },
    ],
  })

  documentarRota(registry, {
    method: 'patch',
    path: '/api/v1/configuracoes',
    tags: TAGS,
    summary: 'Muda as configurações',
    description:
      `${AVISO_DAS_NOTAS_E_DOS_TEXTOS}\n\n` +
      'Recebe só o que muda, pelo menos uma configuração, e devolve todas, como ficaram. A pesquisa recebe os tempos ' +
      'do totem, a nota do motivo e o tamanho dos textos na abertura: a mudança vale na próxima, e quem está com a ' +
      'pesquisa aberta termina com os antigos. Cada avaliação guarda os limites de nota com que nasceu e é ' +
      'classificada por eles até o fim. A mudança vai para a auditoria, com o antes e o depois; um pedido que não ' +
      'muda nada não grava.',
    security: EXIGE_LOGIN,
    requisicao: mudarConfiguracoes,
    respostas: {
      200: respostaJson('As configurações, como ficaram.', envelope(configuracoesSchema), {
        data: paraOPainel({ ...CONFIGURACOES_PADRAO, totem_reinicio_segundos: 12 }),
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'valor fora da faixa, quebrado ou que não é número (no campo, como `totem.reinicioSegundos`, com a faixa ' +
          'na mensagem), a nota baixíssima igual à baixa ou acima dela (no campo que veio; com os dois, na ' +
          'baixíssima), nenhuma configuração no pedido ou uma que não existe.',
        detalhes: [
          {
            campo: 'totem.reinicioSegundos',
            mensagem: mensagemDaFaixa(CHAVES_DO_TOTEM.reinicioSegundos, 'segundos'),
          },
          {
            campo: 'notas.npsLimiteBaixissima',
            mensagem: MENSAGENS_DA_ORDEM.baixissima(CONFIGURACOES_PADRAO.nps_limite_baixa),
          },
        ],
      },
      'NAO_AUTENTICADO',
      SO_O_SUPER_ADMIN,
    ],
  })
}
