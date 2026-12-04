import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'
import { CONFIGURACOES_PADRAO } from '../../shared/constants/configuracoes'
import { documentarRota, EXIGE_LOGIN, respostaJson, type ErroDaRota } from '../../shared/http/documentacao'
import { envelope } from '../../shared/http/respond'
import { MENSAGEM_FORA_DO_SETOR } from '../../shared/security/acesso'
import { MENSAGEM_SETOR_NAO_ENCONTRADO } from '../setores/setores.schemas'
import {
  alterarStatusDaPergunta,
  criarPergunta,
  criarPerguntaGeral,
  editarPergunta,
  EXEMPLO_DAS_SUGESTOES_DO_COMENTARIO,
  listarPerguntas,
  MENSAGEM_LISTA_INCOMPLETA,
  MENSAGEM_LISTA_INCOMPLETA_DAS_GERAIS,
  MENSAGEM_PERGUNTA_NAO_ENCONTRADA,
  MENSAGEM_SO_TODOS_OS_SETORES,
  MENSAGEM_TIPO_TRAVADO,
  MENSAGENS_DAS_OPCOES,
  MENSAGENS_DAS_SUGESTOES,
  ordenarPerguntas,
  ordenarPerguntasGerais,
  perguntaNpsSchema,
  perguntaSchema,
  sugestoesDoComentarioSchema,
  trocarPerguntaNps,
  trocarSugestoesDoComentario,
  type Pergunta,
} from './perguntas.schemas'

const TAGS = ['Perguntas']

const RECEPCAO: Pergunta = {
  id: 12,
  setorId: 1,
  categoriaId: 1,
  texto: 'Como foi o atendimento na recepção?',
  tipo: 'ESCALA_1_5',
  opcoes: null,
  sugestoes: ['Esperei muito tempo', 'Faltou informação'],
  ordem: 1,
  ativa: true,
  temRespostas: true,
}

const ORIENTACOES: Pergunta = {
  id: 13,
  setorId: 1,
  categoriaId: 4,
  texto: 'Você recebeu as orientações sobre o exame?',
  tipo: 'MULTIPLA_ESCOLHA',
  opcoes: ['Sim, e entendi tudo', 'Sim, mas fiquei com dúvidas', 'Não'],
  sugestoes: [],
  ordem: 2,
  ativa: true,
  temRespostas: false,
}

const LIMPEZA: Pergunta = {
  id: 20,
  setorId: null,
  categoriaId: 9,
  texto: 'O hospital estava limpo?',
  tipo: 'ESCALA_1_5',
  opcoes: null,
  sugestoes: [],
  ordem: 1,
  ativa: true,
  temRespostas: true,
}

const PERGUNTAS_DE_EXEMPLO: Pergunta[] = [
  RECEPCAO,
  ORIENTACOES,
  {
    id: 14,
    setorId: 1,
    categoriaId: 7,
    texto: 'O tempo de espera foi informado?',
    tipo: 'SIM_NAO',
    opcoes: null,
    sugestoes: [],
    ordem: 3,
    ativa: false,
    temRespostas: true,
  },
]

/** Quem não tem `perguntas:gerenciar`, quem pede um setor que não é seu e, como em toda rota do painel, quem está com a senha provisória. */
const SEM_PERMISSAO: ErroDaRota = {
  codigo: 'SEM_PERMISSAO',
  quando:
    'sem a permissão `perguntas:gerenciar` (Super Admin e Gestor a têm), num setor que não é da pessoa ou ' +
    'com a senha provisória.',
  mensagem: MENSAGEM_FORA_DO_SETOR,
}

/** A pergunta pelo ID: de outro setor ou, para o Gestor, geral. */
const SEM_PERMISSAO_NA_PERGUNTA: ErroDaRota = {
  codigo: 'SEM_PERMISSAO',
  quando:
    'sem a permissão `perguntas:gerenciar`, numa pergunta de um setor que não é da pessoa, numa pergunta geral ' +
    'para quem não enxerga todos os setores (o Gestor) ou com a senha provisória.',
  mensagem: MENSAGEM_FORA_DO_SETOR,
}

/** Só lê: o Gestor também. */
const SEM_PERMISSAO_PARA_LER: ErroDaRota = {
  codigo: 'SEM_PERMISSAO',
  quando: 'sem a permissão `perguntas:gerenciar` (Super Admin e Gestor a têm) ou com a senha provisória.',
}

/** Muda o que vale para todos os setores: só quem enxerga todos eles (o Super Admin). */
const SO_TODOS_OS_SETORES: ErroDaRota = {
  codigo: 'SEM_PERMISSAO',
  quando:
    'sem a permissão `perguntas:gerenciar`, para quem não enxerga todos os setores (o Gestor) ou com a senha ' +
    'provisória.',
  mensagem: MENSAGEM_SO_TODOS_OS_SETORES,
}

const SETOR_INEXISTENTE: ErroDaRota = {
  codigo: 'NAO_ENCONTRADO',
  quando: 'não existe setor com este ID.',
  mensagem: MENSAGEM_SETOR_NAO_ENCONTRADO,
}

const PERGUNTA_INEXISTENTE: ErroDaRota = {
  codigo: 'NAO_ENCONTRADO',
  quando: 'não existe pergunta com este ID.',
  mensagem: MENSAGEM_PERGUNTA_NAO_ENCONTRADA,
}

const PERGUNTA_INVALIDA: ErroDaRota = {
  codigo: 'VALIDACAO',
  quando:
    'texto fora de 5 a 140 caracteres (em `texto`), categoria inexistente ou desativada (em `categoriaId`), ' +
    'tipo desconhecido (em `tipo`), opções erradas para o tipo (em `opcoes`) ou sugestões erradas para o tipo ' +
    '(em `sugestoes`).',
  detalhes: [{ campo: 'opcoes', mensagem: MENSAGENS_DAS_OPCOES.repetida }],
}

export function documentarPerguntas(registry: OpenAPIRegistry) {
  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/setores/{setorId}/perguntas',
    tags: TAGS,
    summary: 'Perguntas do setor, na ordem',
    description:
      'Ativas e inativas, na ordem da pesquisa e sem paginação. O Gestor só lê as dos seus setores; o Super ' +
      'Admin, as de qualquer um. As perguntas gerais, que a pesquisa mostra depois destas, vêm em ' +
      '`GET /perguntas-gerais`.',
    security: EXIGE_LOGIN,
    requisicao: listarPerguntas,
    respostas: {
      200: respostaJson('As perguntas do setor, na ordem.', envelope(z.array(perguntaSchema)), {
        data: PERGUNTAS_DE_EXEMPLO,
      }),
    },
    erros: ['NAO_AUTENTICADO', SEM_PERMISSAO, SETOR_INEXISTENTE],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/setores/{setorId}/perguntas',
    tags: TAGS,
    summary: 'Cria uma pergunta no setor',
    description: 'A pergunta nasce ativa e entra no fim da ordem do setor. A criação vai para a auditoria.',
    security: EXIGE_LOGIN,
    requisicao: criarPergunta,
    respostas: {
      201: respostaJson('Pergunta criada.', envelope(perguntaSchema), {
        data: { ...ORIENTACOES, id: 15, ordem: 4 },
      }),
    },
    erros: [PERGUNTA_INVALIDA, 'NAO_AUTENTICADO', SEM_PERMISSAO, SETOR_INEXISTENTE],
  })

  documentarRota(registry, {
    method: 'put',
    path: '/api/v1/setores/{setorId}/perguntas/ordem',
    tags: TAGS,
    summary: 'Salva a nova ordem das perguntas do setor',
    description:
      'Recebe os IDs de todas as perguntas do setor, ativas e inativas, na ordem nova. A mudança vai para a ' +
      'auditoria, com a ordem de antes e a de depois.',
    security: EXIGE_LOGIN,
    requisicao: ordenarPerguntas,
    respostas: { 204: { description: 'Ordem salva.' } },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando: 'a lista não tem todas as perguntas do setor, uma vez cada, e só elas (em `ids`).',
        detalhes: [{ campo: 'ids', mensagem: MENSAGEM_LISTA_INCOMPLETA }],
      },
      'NAO_AUTENTICADO',
      SEM_PERMISSAO,
      SETOR_INEXISTENTE,
    ],
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/perguntas-gerais',
    tags: TAGS,
    summary: 'Perguntas gerais, de todos os setores, na ordem',
    description:
      'Ativas e inativas, na ordem e sem paginação. A pesquisa de cada setor mostra as ativas depois das ' +
      'perguntas do setor. O Gestor também lê, para saber o que a pesquisa dos seus setores pergunta.',
    security: EXIGE_LOGIN,
    respostas: {
      200: respostaJson('As perguntas gerais, na ordem.', envelope(z.array(perguntaSchema)), {
        data: [LIMPEZA],
      }),
    },
    erros: ['NAO_AUTENTICADO', SEM_PERMISSAO_PARA_LER],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/perguntas-gerais',
    tags: TAGS,
    summary: 'Cria uma pergunta geral, de todos os setores',
    description:
      'A pergunta nasce ativa, entra no fim da ordem das gerais e passa a aparecer na pesquisa de todos os ' +
      'setores. Só quem enxerga todos os setores cria. A criação vai para a auditoria.',
    security: EXIGE_LOGIN,
    requisicao: criarPerguntaGeral,
    respostas: {
      201: respostaJson('Pergunta criada.', envelope(perguntaSchema), {
        data: { ...LIMPEZA, id: 21, ordem: 2 },
      }),
    },
    erros: [PERGUNTA_INVALIDA, 'NAO_AUTENTICADO', SO_TODOS_OS_SETORES],
  })

  documentarRota(registry, {
    method: 'put',
    path: '/api/v1/perguntas-gerais/ordem',
    tags: TAGS,
    summary: 'Salva a nova ordem das perguntas gerais',
    description:
      'Recebe os IDs de todas as perguntas gerais, ativas e inativas, na ordem nova. Só quem enxerga todos os ' +
      'setores muda. A mudança vai para a auditoria, com a ordem de antes e a de depois.',
    security: EXIGE_LOGIN,
    requisicao: ordenarPerguntasGerais,
    respostas: { 204: { description: 'Ordem salva.' } },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando: 'a lista não tem todas as perguntas gerais, uma vez cada, e só elas (em `ids`).',
        detalhes: [{ campo: 'ids', mensagem: MENSAGEM_LISTA_INCOMPLETA_DAS_GERAIS }],
      },
      'NAO_AUTENTICADO',
      SO_TODOS_OS_SETORES,
    ],
  })

  documentarRota(registry, {
    method: 'patch',
    path: '/api/v1/perguntas/{id}',
    tags: TAGS,
    summary: 'Edita o texto, a categoria, o tipo, as opções e as sugestões',
    description:
      'Recebe a pergunta inteira, como na criação; a ordem e a situação não mudam. Sem o campo `sugestoes`, ' +
      'ficam as que a pergunta já tem (e nenhuma, se ela deixar de ser de 1 a 5). As respostas antigas ' +
      'guardam o texto que o paciente leu. Uma pergunta que já tem respostas não muda de tipo. A edição vai ' +
      'para a auditoria, com o antes e o depois. A pergunta geral só muda por quem enxerga todos os setores.',
    security: EXIGE_LOGIN,
    requisicao: editarPergunta,
    respostas: {
      200: respostaJson('Pergunta editada.', envelope(perguntaSchema), { data: RECEPCAO }),
    },
    erros: [
      PERGUNTA_INVALIDA,
      'NAO_AUTENTICADO',
      SEM_PERMISSAO_NA_PERGUNTA,
      PERGUNTA_INEXISTENTE,
      {
        codigo: 'CONFLITO',
        quando: 'a pergunta já tem respostas e o tipo mudou.',
        mensagem: MENSAGEM_TIPO_TRAVADO,
      },
    ],
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/sugestoes-do-comentario',
    tags: TAGS,
    summary: 'Sugestões do comentário no fim da pesquisa',
    description:
      'As frases prontas que a pesquisa oferece no comentário depois da nota de 0 a 10, uma lista para cada ' +
      'tipo de comentário. São as mesmas em todos os setores, como a nota. Enquanto ninguém as escolhe, vêm as ' +
      'quatro listas vazias. O Gestor também lê.',
    security: EXIGE_LOGIN,
    respostas: {
      200: respostaJson('As sugestões do comentário.', envelope(sugestoesDoComentarioSchema), {
        data: EXEMPLO_DAS_SUGESTOES_DO_COMENTARIO,
      }),
    },
    erros: ['NAO_AUTENTICADO', SEM_PERMISSAO_PARA_LER],
  })

  documentarRota(registry, {
    method: 'put',
    path: '/api/v1/sugestoes-do-comentario',
    tags: TAGS,
    summary: 'Troca as sugestões do comentário no fim da pesquisa',
    description:
      'Recebe as quatro listas, que substituem as atuais inteiras, em todos os setores: a lista vazia tira as ' +
      'sugestões daquele tipo. Só quem enxerga todos os setores muda. A frase escolhida na pesquisa vai para a ' +
      'caixa de texto, e o comentário continua texto livre. A troca vai para a auditoria, com o antes e o ' +
      'depois; um pedido que não muda nada não grava.',
    security: EXIGE_LOGIN,
    requisicao: trocarSugestoesDoComentario,
    respostas: {
      200: respostaJson('Sugestões gravadas, como ficaram.', envelope(sugestoesDoComentarioSchema), {
        data: EXEMPLO_DAS_SUGESTOES_DO_COMENTARIO,
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'uma lista faltando, com mais de 5 frases, com uma frase vazia, com mais de 80 caracteres ou repetida ' +
          '(no tipo do comentário: `ELOGIO`, `RECLAMACAO`, `SUGESTAO` ou `OUTRO`).',
        detalhes: [{ campo: 'RECLAMACAO', mensagem: MENSAGENS_DAS_SUGESTOES.repetida }],
      },
      'NAO_AUTENTICADO',
      SO_TODOS_OS_SETORES,
    ],
  })

  const exemploDaPerguntaNps = { data: { texto: CONFIGURACOES_PADRAO.nps_texto } }

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/pergunta-nps',
    tags: TAGS,
    summary: 'Pergunta de 0 a 10',
    description:
      'O texto da pergunta de 0 a 10, a última da pesquisa, a mesma em todos os setores. Enquanto ninguém o muda, ' +
      'vem o padrão. O Gestor também lê.',
    security: EXIGE_LOGIN,
    respostas: {
      200: respostaJson('A pergunta de 0 a 10.', envelope(perguntaNpsSchema), exemploDaPerguntaNps),
    },
    erros: ['NAO_AUTENTICADO', SEM_PERMISSAO_PARA_LER],
  })

  documentarRota(registry, {
    method: 'put',
    path: '/api/v1/pergunta-nps',
    tags: TAGS,
    summary: 'Troca o texto da pergunta de 0 a 10',
    description:
      'Troca o texto em todos os setores, nas próximas pesquisas: as notas já dadas continuam valendo. Só quem ' +
      'enxerga todos os setores muda. A troca vai para a auditoria, com o antes e o depois; um pedido que não muda ' +
      'nada não grava.',
    security: EXIGE_LOGIN,
    requisicao: trocarPerguntaNps,
    respostas: {
      200: respostaJson('Texto gravado, como ficou.', envelope(perguntaNpsSchema), exemploDaPerguntaNps),
    },
    erros: [
      { codigo: 'VALIDACAO', detalhes: [{ campo: 'texto', mensagem: 'Escreva a pergunta' }] },
      'NAO_AUTENTICADO',
      SO_TODOS_OS_SETORES,
    ],
  })

  documentarRota(registry, {
    method: 'patch',
    path: '/api/v1/perguntas/{id}/status',
    tags: TAGS,
    summary: 'Ativa ou desativa uma pergunta',
    description:
      'Nada é apagado: a pergunta inativa sai da pesquisa, e as respostas dela continuam nos indicadores. ' +
      'A mudança vai para a auditoria.',
    security: EXIGE_LOGIN,
    requisicao: alterarStatusDaPergunta,
    respostas: { 204: { description: 'Situação da pergunta atualizada.' } },
    erros: [
      { codigo: 'VALIDACAO', detalhes: [{ campo: 'ativa', mensagem: 'Obrigatório' }] },
      'NAO_AUTENTICADO',
      SEM_PERMISSAO_NA_PERGUNTA,
      PERGUNTA_INEXISTENTE,
    ],
  })
}
