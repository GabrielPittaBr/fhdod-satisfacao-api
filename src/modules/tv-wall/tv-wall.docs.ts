import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'
import { documentarRota, EXIGE_LOGIN, respostaJson, type ErroDaRota } from '../../shared/http/documentacao'
import { envelope } from '../../shared/http/respond'
import {
  FALHAS_DA_ATIVACAO,
  MENSAGEM_LIMITE_DA_ATIVACAO,
  MINUTOS_DO_CODIGO_DA_TELA,
  MINUTOS_DO_LIMITE_DA_ATIVACAO,
} from '../../shared/rules/codigo-da-tela'
import {
  alterarStatusDaTela,
  ativarTela,
  CABECALHO_DA_TELA,
  codigoDaTelaGeradoSchema,
  criarTela,
  excluirTela,
  gerarCodigoDaTela,
  indicadoresTvSchema,
  MENSAGEM_CODIGO_DE_TELA_DESATIVADA,
  MENSAGEM_CODIGO_NAO_VALE,
  MENSAGEM_TELA_INATIVA,
  MENSAGEM_TELA_NAO_ENCONTRADA,
  MINUTOS_ENTRE_ACESSOS,
  telaTvAtivadaSchema,
  telaTvCriadaSchema,
  telaTvSchema,
  type CodigoDaTelaGerado,
  type IndicadoresTv,
  type TelaTv,
  type TelaTvAtivada,
  type TelaTvCriada,
} from './tv-wall.schemas'

const TAGS = ['TV Wall']

/** Nome, no documento, do esquema de segurança do token da tela (`X-Tv-Token`). */
const ESQUEMA_DO_TOKEN_DA_TELA = 'tokenTv'

const RECEPCAO: TelaTv = {
  id: 1,
  nome: 'Recepção principal',
  ativa: true,
  ultimoAcessoEm: '2026-11-24T14:55:02.318Z',
  codigoExpiraEm: null,
}

const TELAS: TelaTv[] = [
  {
    id: 2,
    nome: 'Corredor da Internação',
    ativa: false,
    ultimoAcessoEm: '2026-11-10T21:40:11.006Z',
    codigoExpiraEm: null,
  },
  {
    id: 3,
    nome: 'Pronto Atendimento',
    ativa: true,
    ultimoAcessoEm: null,
    codigoExpiraEm: '2026-11-24T15:52:40.511Z',
  },
  RECEPCAO,
]

const CODIGO: CodigoDaTelaGerado = {
  codigo: { codigoDeAcesso: '048213', expiraEm: '2026-11-24T15:52:40.511Z' },
}

const CRIADA: TelaTvCriada = {
  tela: {
    id: 3,
    nome: 'Pronto Atendimento',
    ativa: true,
    ultimoAcessoEm: null,
    codigoExpiraEm: CODIGO.codigo.expiraEm,
  },
  token: 'jIWDi92T12y8w3ZdkfQFXBxKOtO28BLzEKAK84UyMNs',
  codigo: CODIGO.codigo,
}

const ATIVADA: TelaTvAtivada = { token: 'Qm3v8Yd0hT2rN6kLp1sWc9zXa4bE7fGj5uI0oR2yT8w' }

const INDICADORES: IndicadoresTv = {
  tela: 'Recepção principal',
  geradoEm: '2026-11-24T15:00:00.000Z',
  mes: { nps: 42, total: 134, promotores: 78, neutros: 34, detratores: 22, mediaEscala: 4.3 },
  npsPorSetor: [
    { setor: 'Pediatria', nps: 71, total: 28 },
    { setor: 'Pronto Atendimento', nps: 38, total: 81 },
    { setor: 'Ambulatório', nps: -4, total: 25 },
  ],
  evolucao: [
    { periodo: '2026-09-07', nps: 35, total: 22 },
    { periodo: '2026-09-14', nps: 41, total: 30 },
    { periodo: '2026-09-21', nps: 38, total: 27 },
    { periodo: '2026-09-28', nps: 44, total: 33 },
    { periodo: '2026-10-05', nps: null, total: 0 },
    { periodo: '2026-10-12', nps: 40, total: 29 },
    { periodo: '2026-10-19', nps: 46, total: 35 },
    { periodo: '2026-10-26', nps: 39, total: 31 },
    { periodo: '2026-11-02', nps: 48, total: 41 },
    { periodo: '2026-11-09', nps: 36, total: 30 },
    { periodo: '2026-11-16', nps: 40, total: 37 },
    { periodo: '2026-11-23', nps: 50, total: 12 },
  ],
  destaques: [
    { setor: 'Pediatria', categoria: 'Limpeza', media: 4.8, percentual45: 96 },
    { setor: 'Pronto Atendimento', categoria: 'Recepção', media: 4.5, percentual45: 90 },
    { setor: 'Ambulatório', categoria: 'Enfermagem', media: 4.4, percentual45: 88 },
  ],
}

/** Quem não tem a permissão de gerenciar as telas e, como em toda rota do painel, quem está com a senha provisória. */
const SEM_PERMISSAO_PARA_GERENCIAR: ErroDaRota = {
  codigo: 'SEM_PERMISSAO',
  quando: 'sem a permissão `tvwall:gerenciar` (só o Super Admin a tem) ou com a senha provisória.',
}

const TELA_INEXISTENTE: ErroDaRota = {
  codigo: 'NAO_ENCONTRADO',
  quando: 'não existe tela com este ID.',
  mensagem: MENSAGEM_TELA_NAO_ENCONTRADA,
}

export function documentarTvWall(registry: OpenAPIRegistry) {
  registry.registerComponent('securitySchemes', ESQUEMA_DO_TOKEN_DA_TELA, {
    type: 'apiKey',
    in: 'header',
    name: CABECALHO_DA_TELA,
    description:
      'O token da tela: o do link, o que vem depois do `#` em `/tv#<token>`, devolvido uma vez só pelo ' +
      '`POST /tv-telas`, ou o que a TV recebeu do `POST /tv/ativacao`. Vale enquanto a tela estiver ativa e até ' +
      'um código dela ser usado, que o troca por outro.',
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/tv-telas',
    tags: TAGS,
    summary: 'Telas de TV cadastradas',
    description:
      'Ativas e desativadas, em ordem alfabética e sem paginação. O token e o código não voltam: só aparecem ' +
      'na resposta que os cria; do código, a lista mostra só até quando ele vale (`codigoExpiraEm`). ' +
      `O \`ultimoAcessoEm\` mostra se a TV está ligada; ele é gravado no máximo a cada ${MINUTOS_ENTRE_ACESSOS} ` +
      'minutos, e a TV consulta os indicadores a cada 30 s.',
    security: EXIGE_LOGIN,
    respostas: {
      200: respostaJson('As telas, em ordem alfabética.', envelope(z.array(telaTvSchema)), { data: TELAS }),
    },
    erros: ['NAO_AUTENTICADO', SEM_PERMISSAO_PARA_GERENCIAR],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/tv-telas',
    tags: TAGS,
    summary: 'Cria uma tela e devolve o token do link e um código de ativação, uma única vez',
    description:
      'A tela nasce ativa. O `token` e o `codigo` só aparecem nesta resposta, que não fica em cache ' +
      '(`Cache-Control: no-store`): o banco guarda os hashes, e nenhum dos dois pode ser mostrado de novo. Há dois ' +
      'jeitos de pôr a tela no ar: abrir na TV o link `/tv#<token>` (o token depois do `#`, a parte da URL que o ' +
      `navegador não envia ao servidor) ou digitar o código em \`/tv\`, que vale ${MINUTOS_DO_CODIGO_DA_TELA} ` +
      'minutos e uma vez só. Perdido o link, gera-se outro código (`POST /tv-telas/{id}/codigo`). A auditoria ' +
      'guarda só a criação, com o nome.',
    security: EXIGE_LOGIN,
    requisicao: criarTela,
    respostas: {
      201: respostaJson('Tela criada, com o token do link e o código.', envelope(telaTvCriadaSchema), {
        data: CRIADA,
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'nome com menos de 2 ou mais de 100 caracteres, sem contar os espaços das pontas (em `nome`).',
        detalhes: [{ campo: 'nome', mensagem: 'Informe onde a tela fica' }],
      },
      'NAO_AUTENTICADO',
      SEM_PERMISSAO_PARA_GERENCIAR,
    ],
  })

  documentarRota(registry, {
    method: 'patch',
    path: '/api/v1/tv-telas/{id}/status',
    tags: TAGS,
    summary: 'Ativa ou desativa uma tela',
    description:
      'Desativada, a tela para de abrir na consulta seguinte da TV, em até 30 s: o link recebe 401, e o código ' +
      'pendente, se houver, é apagado. Ativada de novo, o mesmo token volta a abrir, mas o código não volta. Nada ' +
      'é apagado: para tirar a tela da lista, use o `DELETE`.',
    security: EXIGE_LOGIN,
    requisicao: alterarStatusDaTela,
    respostas: { 204: { description: 'Situação da tela atualizada.' } },
    erros: [
      { codigo: 'VALIDACAO', detalhes: [{ campo: 'ativa', mensagem: 'Obrigatório' }] },
      'NAO_AUTENTICADO',
      SEM_PERMISSAO_PARA_GERENCIAR,
      TELA_INEXISTENTE,
    ],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/tv-telas/{id}/codigo',
    tags: TAGS,
    summary: 'Gera outro código de ativação para a tela',
    description:
      `O código vale ${MINUTOS_DO_CODIGO_DA_TELA} minutos e uma vez só, e só aparece nesta resposta, que não ` +
      'fica em cache (`Cache-Control: no-store`). O código anterior da tela, se houver, deixa de valer na hora. ' +
      'Gerar não derruba ninguém: o token de agora continua abrindo a TV até o código novo ser usado. Uma tela é ' +
      'uma TV: trocar de aparelho, perder o link ou desconfiar de que ele vazou se resolve com outro código, sem ' +
      'excluir a tela. A geração vai para a auditoria (`geracao_de_codigo_de_tela_de_tv`), sem o código.',
    security: EXIGE_LOGIN,
    requisicao: gerarCodigoDaTela,
    respostas: {
      200: respostaJson('O código novo.', envelope(codigoDaTelaGeradoSchema), { data: CODIGO }),
    },
    erros: [
      'NAO_AUTENTICADO',
      SEM_PERMISSAO_PARA_GERENCIAR,
      TELA_INEXISTENTE,
      {
        codigo: 'CONFLITO',
        quando: 'a tela está desativada: ela precisa ser ativada antes.',
        mensagem: MENSAGEM_CODIGO_DE_TELA_DESATIVADA,
      },
    ],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/tv/ativacao',
    tags: TAGS,
    summary: 'A TV troca o código de 6 números pelo token dela',
    description:
      'Sem login: a TV manda o código gerado no painel e recebe um token novo, só dela, que manda no ' +
      `\`${CABECALHO_DA_TELA}\` do \`GET /tv/indicadores\`, como o do link. O token novo toma o lugar do ` +
      'anterior da tela, que para de abrir na consulta seguinte; o código é apagado e o último acesso passa para ' +
      'agora, na mesma gravação. De dois usos do mesmo código ao mesmo tempo, só um entra. A resposta não fica em ' +
      `cache (\`Cache-Control: no-store\`). Depois de ${FALHAS_DA_ATIVACAO} falhas em ` +
      `${MINUTOS_DO_LIMITE_DA_ATIVACAO} minutos no mesmo IP, 429; a ativação que dá certo não conta. A ativação ` +
      'não entra na auditoria, porque a TV não tem login: fica no log, com o ID da tela.',
    requisicao: ativarTela,
    respostas: {
      200: respostaJson('A tela está no ar, com o token novo.', envelope(telaTvAtivadaSchema), {
        data: ATIVADA,
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando: 'o código não tem 6 algarismos (em `codigoDeAcesso`).',
        detalhes: [{ campo: 'codigoDeAcesso', mensagem: 'Digite os 6 números do código' }],
      },
      {
        codigo: 'NAO_ENCONTRADO',
        quando:
          'código que não existe, vencido, já usado ou de uma tela desativada: sempre a mesma resposta.',
        mensagem: MENSAGEM_CODIGO_NAO_VALE,
      },
      {
        codigo: 'LIMITE_ATINGIDO',
        quando: `${FALHAS_DA_ATIVACAO} falhas em ${MINUTOS_DO_LIMITE_DA_ATIVACAO} minutos no mesmo IP.`,
        mensagem: MENSAGEM_LIMITE_DA_ATIVACAO,
      },
    ],
  })

  documentarRota(registry, {
    method: 'delete',
    path: '/api/v1/tv-telas/{id}',
    tags: TAGS,
    summary: 'Exclui uma tela',
    description:
      'Apaga a tela de verdade, ativa ou desativada, e ela sai da lista. O link para na consulta seguinte da TV, ' +
      'em até 30 s, com o mesmo 401 da tela desativada. A tela de TV é a única coisa que sai do banco: setores, ' +
      'perguntas, categorias e usuários são só desativados, porque o histórico das respostas aponta para eles. ' +
      'A exclusão vai para a auditoria com o nome, a situação, a criação e o último acesso da tela, e não se ' +
      'desfaz: para voltar, crie outra tela, com um link novo.',
    security: EXIGE_LOGIN,
    requisicao: excluirTela,
    respostas: { 204: { description: 'Tela excluída.' } },
    erros: ['NAO_AUTENTICADO', SEM_PERMISSAO_PARA_GERENCIAR, TELA_INEXISTENTE],
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/tv/indicadores',
    tags: TAGS,
    summary: 'Indicadores gerais para a TV',
    description:
      `Sem login: vale o token do link da tela, no cabeçalho \`${CABECALHO_DA_TELA}\`. A TV consulta a cada 30 s. ` +
      'Os números juntam todos os setores, também os desativados, com as mesmas contas do dashboard e pela data ' +
      'do atendimento, e são só contagens e médias: nenhum comentário, telefone ou texto escrito pelo paciente. ' +
      `O último acesso da tela é gravado no máximo a cada ${MINUTOS_ENTRE_ACESSOS} minutos.`,
    security: [{ [ESQUEMA_DO_TOKEN_DA_TELA]: [] }],
    respostas: {
      200: respostaJson('Os números da TV.', envelope(indicadoresTvSchema), { data: INDICADORES }),
    },
    erros: [
      {
        codigo: 'NAO_AUTENTICADO',
        quando:
          'sem o token, com um que não existe (também o de uma tela excluída ou o que um código já trocou) ou com o ' +
          'de uma tela desativada.',
        mensagem: MENSAGEM_TELA_INATIVA,
      },
    ],
  })
}
