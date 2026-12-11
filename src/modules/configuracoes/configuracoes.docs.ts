import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { CONFIGURACOES_PADRAO } from '../../shared/constants/configuracoes'
import { documentarRota, EXIGE_LOGIN, respostaJson } from '../../shared/http/documentacao'
import { envelope } from '../../shared/http/respond'
import {
  CHAVES_DO_TOTEM,
  configuracoesSchema,
  mensagemDaFaixaEmSegundos,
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
      'Os tempos do totem, cada um com o valor de agora, o padrão e a faixa aceita. Enquanto ninguém os muda, o valor ' +
      'é o padrão. Os limites de nota e o tamanho dos textos ainda não mudam por aqui; a pergunta de 0 a 10 e as ' +
      'sugestões do comentário têm as próprias rotas, em Perguntas.',
    security: EXIGE_LOGIN,
    respostas: {
      200: respostaJson('As configurações.', envelope(configuracoesSchema), {
        data: paraOPainel(CONFIGURACOES_PADRAO),
      }),
    },
    erros: ['NAO_AUTENTICADO', SO_O_SUPER_ADMIN],
  })

  documentarRota(registry, {
    method: 'patch',
    path: '/api/v1/configuracoes',
    tags: TAGS,
    summary: 'Muda as configurações',
    description:
      'Recebe só o que muda, pelo menos uma configuração, e devolve todas, como ficaram. O totem recebe os tempos na ' +
      'abertura da pesquisa: a mudança vale na próxima, e a que já está na tela continua com os antigos. Nenhuma ' +
      'avaliação gravada e nenhum indicador dependem deles. A mudança vai para a auditoria, com o antes e o depois; ' +
      'um pedido que não muda nada não grava.',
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
          'na mensagem), nenhuma configuração no pedido ou uma que não existe.',
        detalhes: [
          {
            campo: 'totem.reinicioSegundos',
            mensagem: mensagemDaFaixaEmSegundos(CHAVES_DO_TOTEM.reinicioSegundos),
          },
        ],
      },
      'NAO_AUTENTICADO',
      SO_O_SUPER_ADMIN,
    ],
  })
}
