import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'
import { documentarRota, EXIGE_LOGIN, respostaJson, type ErroDaRota } from '../../shared/http/documentacao'
import { envelope } from '../../shared/http/respond'
import { MENSAGEM_FORA_DO_SETOR } from '../../shared/security/acesso'
import { MENSAGEM_SETOR_NAO_ENCONTRADO } from '../setores/setores.schemas'
import {
  alterarStatusDaPergunta,
  criarPergunta,
  editarPergunta,
  EXEMPLO_DAS_SUGESTOES_DO_COMENTARIO,
  lerSugestoesDoComentario,
  listarPerguntas,
  MENSAGEM_LISTA_INCOMPLETA,
  MENSAGEM_PERGUNTA_NAO_ENCONTRADA,
  MENSAGEM_TIPO_TRAVADO,
  MENSAGENS_DAS_OPCOES,
  MENSAGENS_DAS_SUGESTOES,
  ordenarPerguntas,
  perguntaSchema,
  sugestoesDoComentarioSchema,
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
      'Admin, as de qualquer um.',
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
    method: 'patch',
    path: '/api/v1/perguntas/{id}',
    tags: TAGS,
    summary: 'Edita o texto, a categoria, o tipo, as opções e as sugestões',
    description:
      'Recebe a pergunta inteira, como na criação; a ordem e a situação não mudam. Sem o campo `sugestoes`, ' +
      'ficam as que a pergunta já tem (e nenhuma, se ela deixar de ser de 1 a 5). As respostas antigas ' +
      'guardam o texto que o paciente leu. Uma pergunta que já tem respostas não muda de tipo. A edição vai ' +
      'para a auditoria, com o antes e o depois.',
    security: EXIGE_LOGIN,
    requisicao: editarPergunta,
    respostas: {
      200: respostaJson('Pergunta editada.', envelope(perguntaSchema), { data: RECEPCAO }),
    },
    erros: [
      PERGUNTA_INVALIDA,
      'NAO_AUTENTICADO',
      SEM_PERMISSAO,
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
    path: '/api/v1/setores/{setorId}/sugestoes-do-comentario',
    tags: TAGS,
    summary: 'Sugestões do comentário no fim da pesquisa do setor',
    description:
      'As frases prontas que a pesquisa do setor oferece no comentário depois da nota de 0 a 10, uma lista para ' +
      'cada tipo de comentário. O setor que nunca as escolheu vem com as quatro listas vazias. O Gestor só lê as ' +
      'dos seus setores.',
    security: EXIGE_LOGIN,
    requisicao: lerSugestoesDoComentario,
    respostas: {
      200: respostaJson('As sugestões do comentário do setor.', envelope(sugestoesDoComentarioSchema), {
        data: EXEMPLO_DAS_SUGESTOES_DO_COMENTARIO,
      }),
    },
    erros: ['NAO_AUTENTICADO', SEM_PERMISSAO, SETOR_INEXISTENTE],
  })

  documentarRota(registry, {
    method: 'put',
    path: '/api/v1/setores/{setorId}/sugestoes-do-comentario',
    tags: TAGS,
    summary: 'Troca as sugestões do comentário no fim da pesquisa do setor',
    description:
      'Recebe as quatro listas, que substituem as do setor inteiras: a lista vazia tira as sugestões daquele ' +
      'tipo. A frase escolhida na pesquisa vai para a caixa de texto, e o comentário continua texto livre. A ' +
      'troca vai para a auditoria, com o antes e o depois; um pedido que não muda nada não grava.',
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
      SEM_PERMISSAO,
      SETOR_INEXISTENTE,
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
      SEM_PERMISSAO,
      PERGUNTA_INEXISTENTE,
    ],
  })
}
