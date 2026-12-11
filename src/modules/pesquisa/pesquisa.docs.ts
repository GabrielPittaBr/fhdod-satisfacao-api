import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { CONFIGURACOES_PADRAO } from '../../shared/constants/configuracoes'
import { documentarRota, respostaJson, type ErroDaRota } from '../../shared/http/documentacao'
import { envelope } from '../../shared/http/respond'
import { z } from 'zod'
import { EXEMPLO_DAS_SUGESTOES_DO_COMENTARIO } from '../perguntas/perguntas.schemas'
import {
  abrirPesquisa,
  apagarRespostaDaPergunta,
  avaliacaoGravadaSchema,
  CABECALHO_DO_COMPLEMENTO,
  complementarResposta,
  enviarResposta,
  enviarRespostasGerais,
  gravarNota,
  gravarRespostaDaPergunta,
  MAXIMO_DE_SETORES_NO_ENVIO,
  MENSAGEM_JA_ENVIADA,
  MENSAGEM_NOTA_ANTES_DO_COMPLEMENTO,
  MENSAGEM_NPS,
  MENSAGEM_PESQUISA_INDISPONIVEL,
  MENSAGEM_PRAZO_DA_AVALIACAO,
  MENSAGEM_PRAZO_DO_COMPLEMENTO,
  MENSAGEM_SEM_RESPOSTA,
  MENSAGENS_DO_COMPLEMENTO,
  MENSAGENS_DO_ENVIO_GERAL,
  MENSAGENS_DOS_ITENS,
  pesquisaGeralSchema,
  pesquisaPublicaSchema,
  respostaCriadaDoSetorSchema,
  respostaCriadaSchema,
  type AvaliacaoGravada,
  type PesquisaGeral,
  type PesquisaPublica,
  type RespostaCriada,
  type RespostaCriadaDoSetor,
  TEXTO_MAXIMO,
} from './pesquisa.schemas'

const TAGS = ['Pesquisa pública']

/** Nome, no documento, do esquema de segurança do token da avaliação. */
const ESQUEMA_DO_TOKEN_DE_COMPLEMENTO = 'tokenComplemento'

const ATE_NOTA = CONFIGURACOES_PADRAO.escala_motivo_ate_nota

const SEM_SUGESTOES_DO_COMENTARIO = { ELOGIO: [], RECLAMACAO: [], SUGESTAO: [], OUTRO: [] }

const PESQUISA_DE_EXEMPLO: PesquisaPublica = {
  setor: {
    nome: 'Pronto Atendimento',
    slug: 'pronto-atendimento',
    sugestoesDoComentario: EXEMPLO_DAS_SUGESTOES_DO_COMENTARIO,
  },
  perguntas: [
    {
      id: 12,
      texto: 'Como foi o atendimento na recepção?',
      tipo: 'ESCALA_1_5',
      opcoes: null,
      motivo: { ateNota: ATE_NOTA, sugestoes: ['Esperei muito tempo', 'Faltou informação'] },
    },
    {
      id: 13,
      texto: 'Você recebeu as orientações sobre o exame?',
      tipo: 'MULTIPLA_ESCOLHA',
      opcoes: ['Sim, e entendi tudo', 'Sim, mas fiquei com dúvidas', 'Não'],
      motivo: null,
    },
    { id: 14, texto: 'O tempo de espera foi informado?', tipo: 'SIM_NAO', opcoes: null, motivo: null },
  ],
  turnos: [
    { id: 1, nome: 'Manhã', horaInicio: '07:00', horaFim: '13:00' },
    { id: 2, nome: 'Tarde', horaInicio: '13:00', horaFim: '19:00' },
    { id: 3, nome: 'Noite', horaInicio: '19:00', horaFim: '07:00' },
  ],
  npsTexto: CONFIGURACOES_PADRAO.nps_texto,
  textoLimiteCaracteres: CONFIGURACOES_PADRAO.texto_limite_caracteres,
  totem: {
    reinicioSegundos: CONFIGURACOES_PADRAO.totem_reinicio_segundos,
    inatividadeSegundos: CONFIGURACOES_PADRAO.totem_inatividade_segundos,
  },
}

const RESPOSTA_CRIADA: RespostaCriada = {
  id: 845,
  classificacao: 'BAIXA',
  concluida: false,
  tokenComplemento: 'kZ3pX9qT2vLm8RwYc4Nf6Hb1Jd7Ks0Ga5Ue3Oi9Py2',
  expiraEm: '2026-11-10T14:52:00.000Z',
}

const AVALIACAO_GRAVADA: AvaliacaoGravada = {
  id: 845,
  classificacao: 'BAIXA',
  concluida: false,
  expiraEm: '2026-11-10T14:55:00.000Z',
}

const PESQUISA_GERAL_DE_EXEMPLO: PesquisaGeral = {
  setores: [
    {
      nome: 'Laboratório',
      slug: 'laboratorio',
      descricao: 'Coleta e exames',
      perguntas: [
        {
          id: 21,
          texto: 'Como foi a coleta do exame?',
          tipo: 'ESCALA_1_5',
          opcoes: null,
          motivo: { ateNota: ATE_NOTA, sugestoes: [] },
        },
      ],
      sugestoesDoComentario: SEM_SUGESTOES_DO_COMENTARIO,
    },
    {
      nome: 'Pronto Atendimento',
      slug: 'pronto-atendimento',
      descricao: 'Urgência e emergência, 24 horas',
      perguntas: PESQUISA_DE_EXEMPLO.perguntas,
      sugestoesDoComentario: EXEMPLO_DAS_SUGESTOES_DO_COMENTARIO,
    },
  ],
  turnos: PESQUISA_DE_EXEMPLO.turnos,
  npsTexto: PESQUISA_DE_EXEMPLO.npsTexto,
  textoLimiteCaracteres: PESQUISA_DE_EXEMPLO.textoLimiteCaracteres,
  totem: PESQUISA_DE_EXEMPLO.totem,
}

const RESPOSTAS_CRIADAS_DOS_SETORES: RespostaCriadaDoSetor[] = [
  {
    slug: 'laboratorio',
    id: 846,
    classificacao: 'NORMAL',
    concluida: true,
    tokenComplemento: 'Qm7vT1xZ8cLp3RwYk5Nd2Hf9Jb6Ks4Ga0Ue1Oi7Py3',
    expiraEm: '2026-11-10T14:52:00.000Z',
  },
  {
    slug: 'pronto-atendimento',
    id: 847,
    classificacao: 'BAIXA',
    concluida: true,
    tokenComplemento: 'Vn2pR8yW5qMx1LsTc7Kd4Gh0Jf3Bz9Ea6Ui2Oo8Py5',
    expiraEm: '2026-11-10T14:52:00.000Z',
  },
]

const PESQUISA_INDISPONIVEL: ErroDaRota = {
  codigo: 'NAO_ENCONTRADO',
  quando: 'não existe setor com este endereço, ou ele está desativado.',
  mensagem: MENSAGEM_PESQUISA_INDISPONIVEL,
}

const LIMITE_DE_ENVIOS: ErroDaRota = {
  codigo: 'LIMITE_ATINGIDO',
  quando:
    'mais de 30 criações do mesmo IP em 15 minutos, somando as de um setor e as da pesquisa geral. Uma ' +
    'pesquisa geral conta uma vez, com qualquer número de setores: a primeira chamada com a ' +
    '`chaveDaPesquisaGeral` conta, e as seguintes com a mesma chave, uma por setor e o envio da nota, não.',
  mensagem: 'Muitas avaliações enviadas desta rede. Espere alguns minutos e tente de novo.',
}

const TOKEN_DA_AVALIACAO: ErroDaRota = {
  codigo: 'NAO_AUTENTICADO',
  quando:
    'sem o token, com o token de outra avaliação, vencido (30 minutos sem gravação) ou já usado pelo ' +
    'complemento.',
  mensagem: MENSAGEM_PRAZO_DA_AVALIACAO,
}

const AVALIACAO_CONCLUIDA: ErroDaRota = {
  codigo: 'CONFLITO',
  quando: 'a avaliação já tem a nota de 0 a 10: depois dela, as respostas não mudam mais.',
  mensagem: MENSAGEM_JA_ENVIADA,
}

export function documentarPesquisa(registry: OpenAPIRegistry) {
  registry.registerComponent('securitySchemes', ESQUEMA_DO_TOKEN_DE_COMPLEMENTO, {
    type: 'apiKey',
    in: 'header',
    name: CABECALHO_DO_COMPLEMENTO,
    description:
      'O `tokenComplemento` devolvido na criação da avaliação: grava as próximas respostas, a nota de 0 a 10 e, ' +
      'depois dela, o comentário e o telefone. Vale até 30 minutos depois da última gravação, e o complemento o ' +
      'usa e o apaga. O nome vem de quando ele só servia ao complemento.',
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/publico/setores/{slug}/pesquisa',
    tags: TAGS,
    summary: 'Abre a pesquisa do setor',
    description:
      'Sem login. O nome do setor, as perguntas ativas na ordem (as do setor e depois as gerais, que valem ' +
      'para todos os setores), os turnos e os textos e tempos que a tela usa, lidos das configurações. As ' +
      'sugestões de resposta vêm prontas: as do motivo, em cada pergunta de 1 a 5 (`motivo.sugestoes`), e as do ' +
      'comentário, por tipo, no setor (`setor.sugestoesDoComentario`), as mesmas em todos os setores.',
    requisicao: abrirPesquisa,
    respostas: {
      200: respostaJson('A pesquisa do setor.', envelope(pesquisaPublicaSchema), {
        data: PESQUISA_DE_EXEMPLO,
      }),
    },
    erros: [PESQUISA_INDISPONIVEL],
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/publico/pesquisa',
    tags: TAGS,
    summary: 'Abre a pesquisa geral',
    description:
      'Sem login. A pesquisa do link geral (`/avaliar`) e do totem geral (`/totem`), em que a pessoa escolhe um ' +
      'ou mais setores e responde só as perguntas deles: os setores ativos em ordem alfabética, cada um com a ' +
      'descrição e as perguntas ativas na ordem (as do setor e depois as gerais, que se repetem em todos), os ' +
      'turnos e os textos e tempos que a tela usa, lidos das configurações. Cada setor traz as sugestões do ' +
      'comentário, as mesmas em todos, e cada pergunta de 1 a 5, as do motivo. Sem setores ativos, a lista vem ' +
      'vazia, e os outros campos vêm do mesmo jeito.',
    respostas: {
      200: respostaJson('A pesquisa geral.', envelope(pesquisaGeralSchema), {
        data: PESQUISA_GERAL_DE_EXEMPLO,
      }),
    },
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/publico/setores/{slug}/respostas',
    tags: TAGS,
    summary: 'Cria a avaliação na primeira resposta, ou a envia de uma vez',
    description:
      'Sem login, com limite de criações por IP (os IPs do `RATE_LIMIT_ALLOWLIST`, como o do hospital, ficam ' +
      'fora dele). Cada resposta é gravada na hora (ticket 30): a avaliação nasce na primeira resposta, com a ' +
      'data, o turno, o canal e a chave, e fica aberta; as próximas respostas vão pelo `PUT` do item, e a nota ' +
      'de 0 a 10, pelo `PUT` da nota. Se a pessoa pulou todas as perguntas, a avaliação nasce com a nota, já ' +
      'concluída. Devolve a classificação pelo que a avaliação tem até ali e o token da avaliação, numa ' +
      'resposta sem cache. ' +
      'A mesma `chaveIdempotencia` de novo devolve a avaliação gravada, com um token novo, que substitui o ' +
      'anterior. Se ela ainda não tem a nota, o envio entra: as respostas dele trocam as da mesma pergunta e, com ' +
      'a nota, a avaliação é concluída e as respostas que não vieram saem. É o envio com tudo de uma vez, que o ' +
      'front usa na nota quando uma gravação no meio falhou. Na avaliação concluída, o reenvio não muda nada. O ' +
      'IP de quem envia não é gravado.',
    requisicao: enviarResposta,
    respostas: {
      201: respostaJson('Avaliação gravada (ou já gravada, num reenvio).', envelope(respostaCriadaSchema), {
        data: RESPOSTA_CRIADA,
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'um item em `detalhes` por problema: NPS fora de 0 a 10 (em `nps`), nenhuma resposta e nenhuma nota ' +
          '(em `itens`), data futura (em `dataAtendimento`), turno inexistente (em `turnoId`), chave que não é ' +
          'UUID (em `chaveIdempotencia` ou `chaveDaPesquisaGeral`), pergunta que não é uma ativa do setor ou ' +
          'repetida (em `itens.N`), valor errado para o tipo da pergunta (em `itens.N.valorNumero` ou ' +
          '`itens.N.valorTexto`) e o campo isca preenchido (em `site`).',
        detalhes: [{ campo: 'itens', mensagem: MENSAGEM_SEM_RESPOSTA }],
      },
      PESQUISA_INDISPONIVEL,
      {
        codigo: 'CONFLITO',
        quando: 'a chave já foi usada numa avaliação de outro setor, ou numa avaliação já complementada.',
        mensagem: MENSAGEM_JA_ENVIADA,
      },
      LIMITE_DE_ENVIOS,
    ],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/publico/respostas',
    tags: TAGS,
    summary: 'Envia a nota de 0 a 10 de um ou mais setores',
    description:
      'Sem login, com o mesmo limite de criações do envio de um setor. Na pesquisa geral, a avaliação de cada ' +
      'setor nasce na primeira resposta dele, pelo `POST /publico/setores/{slug}/respostas`, com a data, o ' +
      'turno e o canal da pesquisa geral. Esta rota leva a nota de 0 a 10, que vale para todos os setores ' +
      'escolhidos, com as respostas de cada um: conclui as avaliações que já nasceram, achadas pela chave da ' +
      'criação (as respostas do envio trocam as gravadas, e as que não vieram saem), e cria as dos setores sem ' +
      'resposta. Cada avaliação fica com os itens do próprio setor, a classificação pelas notas dele e um token ' +
      'novo. Tudo entra numa transação só: com um problema em qualquer setor, nada é gravado. A resposta vem na ' +
      'ordem do pedido, sem cache. O comentário e o telefone vão depois, pelo complemento de uma delas. ' +
      'Reenviar as mesmas chaves, com todas as avaliações já concluídas, as devolve como foram gravadas, com ' +
      'tokens novos. O IP de quem envia não é gravado.',
    requisicao: enviarRespostasGerais,
    respostas: {
      201: respostaJson(
        'Avaliações gravadas (ou já gravadas, num reenvio), uma por setor, na ordem do pedido.',
        envelope(z.array(respostaCriadaDoSetorSchema)),
        { data: RESPOSTAS_CRIADAS_DOS_SETORES },
      ),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'um item em `detalhes` por problema: nenhum setor ou mais de ' +
          `${MAXIMO_DE_SETORES_NO_ENVIO} (em \`setores\`), setor repetido, inexistente ou desativado (em ` +
          '`setores.N.slug`), chave repetida ou que não é UUID (em `setores.N.chaveIdempotencia`), pergunta que ' +
          'não é uma ativa daquele setor ou repetida (em `setores.N.itens.M`), valor errado para o tipo da ' +
          'pergunta (em `setores.N.itens.M.valorNumero` ou `setores.N.itens.M.valorTexto`), e o NPS, a data, o ' +
          'turno e o campo isca como no envio de um setor.',
        detalhes: [{ campo: 'setores.1.slug', mensagem: MENSAGENS_DO_ENVIO_GERAL.setorIndisponivel }],
      },
      {
        codigo: 'CONFLITO',
        quando:
          'só parte das avaliações já foi concluída, uma chave foi usada noutro setor ou uma das avaliações já ' +
          'foi complementada.',
        mensagem: MENSAGEM_JA_ENVIADA,
      },
      LIMITE_DE_ENVIOS,
    ],
  })

  documentarRota(registry, {
    method: 'put',
    path: '/api/v1/publico/respostas/{id}/itens/{perguntaId}',
    tags: TAGS,
    summary: 'Grava a resposta de uma pergunta',
    description:
      `Sem login: vale o token da avaliação, no cabeçalho \`${CABECALHO_DO_COMPLEMENTO}\`. Grava a resposta ` +
      'de uma pergunta ativa do setor da avaliação, ou a troca pela nova, quando a pessoa volta e muda a ' +
      'resposta, com as mesmas regras de valor do envio, inclusive o motivo da nota ruim. Refaz a ' +
      'classificação com o que a avaliação tem e estende o prazo do token por mais 30 minutos. Sem limite por ' +
      'IP: só passa quem tem o token, que nasceu numa criação já contada.',
    security: [{ [ESQUEMA_DO_TOKEN_DE_COMPLEMENTO]: [] }],
    requisicao: gravarRespostaDaPergunta,
    respostas: {
      200: respostaJson('Resposta gravada.', envelope(avaliacaoGravadaSchema), { data: AVALIACAO_GRAVADA }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'um item em `detalhes` por problema: pergunta que não é uma ativa do setor da avaliação (em ' +
          '`perguntaId`), valor errado para o tipo da pergunta (em `valorNumero` ou `valorTexto`) e motivo fora ' +
          'da nota, vazio ou longo demais (em `motivo`).',
        detalhes: [{ campo: 'valorNumero', mensagem: MENSAGENS_DOS_ITENS.escala }],
      },
      TOKEN_DA_AVALIACAO,
      AVALIACAO_CONCLUIDA,
    ],
  })

  documentarRota(registry, {
    method: 'delete',
    path: '/api/v1/publico/respostas/{id}/itens/{perguntaId}',
    tags: TAGS,
    summary: 'Apaga a resposta de uma pergunta',
    description:
      `Sem login: vale o token da avaliação, no cabeçalho \`${CABECALHO_DO_COMPLEMENTO}\`. Apaga a resposta ` +
      'da pergunta, quando a pessoa volta e pula; sem resposta para apagar, nada muda. Refaz a classificação e ' +
      'estende o prazo do token. A avaliação que fica sem resposta nenhuma continua aberta, à espera das ' +
      'próximas, mas não aparece no painel enquanto estiver vazia.',
    security: [{ [ESQUEMA_DO_TOKEN_DE_COMPLEMENTO]: [] }],
    requisicao: apagarRespostaDaPergunta,
    respostas: {
      200: respostaJson('Resposta apagada.', envelope(avaliacaoGravadaSchema), { data: AVALIACAO_GRAVADA }),
    },
    erros: [TOKEN_DA_AVALIACAO, AVALIACAO_CONCLUIDA],
  })

  documentarRota(registry, {
    method: 'put',
    path: '/api/v1/publico/respostas/{id}/nps',
    tags: TAGS,
    summary: 'Grava a nota de 0 a 10 e conclui a avaliação',
    description:
      `Sem login: vale o token da avaliação, no cabeçalho \`${CABECALHO_DO_COMPLEMENTO}\`. Grava a nota, ` +
      'conclui a avaliação e devolve a classificação final. Depois dela, as respostas não mudam mais, e o ' +
      'token, com o prazo estendido, vale para o complemento. A mesma nota de novo devolve a avaliação como ' +
      'está; uma nota diferente dá 409.',
    security: [{ [ESQUEMA_DO_TOKEN_DE_COMPLEMENTO]: [] }],
    requisicao: gravarNota,
    respostas: {
      200: respostaJson('Avaliação concluída.', envelope(avaliacaoGravadaSchema), {
        data: { ...AVALIACAO_GRAVADA, concluida: true },
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando: 'a nota não é um inteiro de 0 a 10 (em `nps`).',
        detalhes: [{ campo: 'nps', mensagem: MENSAGEM_NPS }],
      },
      TOKEN_DA_AVALIACAO,
      {
        codigo: 'CONFLITO',
        quando: 'a avaliação já foi concluída com outra nota.',
        mensagem: MENSAGEM_JA_ENVIADA,
      },
    ],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/publico/respostas/{id}/complemento',
    tags: TAGS,
    summary: 'Anexa o comentário e o pedido de retorno',
    description:
      `Sem login: vale o token da avaliação, no cabeçalho \`${CABECALHO_DO_COMPLEMENTO}\`, uma vez só, ` +
      'depois da nota de 0 a 10 e até 30 minutos depois da última gravação. Anexa o comentário, o pedido de ' +
      'retorno ou os dois, numa chamada só: ' +
      'depois dela, o token não vale mais, mesmo dentro do prazo. O telefone é gravado cifrado (AES-256-GCM), ' +
      'com os 4 últimos dígitos em claro e a hora do consentimento, e o pedido de retorno nasce `NOVO`. Um ' +
      'erro de validação não gasta o token. O telefone não aparece em nenhuma resposta nem no log.',
    security: [{ [ESQUEMA_DO_TOKEN_DE_COMPLEMENTO]: [] }],
    requisicao: complementarResposta,
    respostas: { 204: { description: 'Complemento gravado.' } },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'um item em `detalhes` por problema: corpo sem o comentário nem o telefone (em `body`), tipo fora da ' +
          'lista (em `comentario.tipo`), texto vazio ou com mais de ' +
          `${TEXTO_MAXIMO} caracteres (em \`comentario.texto\`), ` +
          'telefone sem DDD ou sem 10 ou 11 dígitos (em `contato.telefone`) e consentimento que não é `true` (em ' +
          '`contato.consentimento`).',
        detalhes: [{ campo: 'contato.telefone', mensagem: MENSAGENS_DO_COMPLEMENTO.telefone }],
      },
      {
        codigo: 'NAO_AUTENTICADO',
        quando: 'sem o token, com o token de outra avaliação, vencido ou já usado.',
        mensagem: MENSAGEM_PRAZO_DO_COMPLEMENTO,
      },
      {
        codigo: 'CONFLITO',
        quando: 'a avaliação ainda não tem a nota de 0 a 10: o comentário e o telefone vêm depois dela.',
        mensagem: MENSAGEM_NOTA_ANTES_DO_COMPLEMENTO,
      },
    ],
  })
}
