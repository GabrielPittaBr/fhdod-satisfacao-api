import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { documentarRota, EXIGE_LOGIN, respostaJson, type ErroDaRota } from '../../shared/http/documentacao'
import { MENSAGENS_DOS_FILTROS } from '../../shared/http/filtros-do-painel'
import { POR_PAGINA_MAXIMO, POR_PAGINA_PADRAO } from '../../shared/http/pagination'
import { envelope, lista } from '../../shared/http/respond'
import { MENSAGEM_FORA_DO_SETOR } from '../../shared/security/acesso'
import {
  assumirPedido,
  buscarContato,
  devolverPedido,
  encerrarPedido,
  listarContatos,
  MENSAGEM_PEDIDO_NAO_ENCONTRADO,
  MENSAGENS_DO_ATENDIMENTO,
  MENSAGENS_DO_CORPO,
  MENSAGENS_DO_DESFECHO,
  pedidoRetornoDetalheSchema,
  pedidoRetornoSchema,
  registrarLigacao,
  revelarTelefone,
  telefoneReveladoSchema,
  type PedidoRetorno,
  type PedidoRetornoDetalhe,
} from './contatos.schemas'

const TAGS = ['Pedidos de retorno']

const MARIA = { id: 4, nome: 'Maria Souza' }

const NOVO: PedidoRetorno = {
  id: 31,
  respostaId: 845,
  setor: 'Pronto Atendimento',
  dataAtendimento: '2026-12-06',
  nps: 3,
  classificacao: 'BAIXA',
  comentario: { tipo: 'RECLAMACAO', texto: 'Esperei mais de duas horas sem nenhuma informação.' },
  telefoneMascarado: '•••• 0042',
  consentimentoEm: '2026-12-06T14:23:10.000Z',
  status: 'NOVO',
  responsavel: null,
  assumidoEm: null,
  ligacoes: 0,
  ultimaLigacao: null,
  encerramento: null,
}

const ASSUMIDO: PedidoRetorno = {
  ...NOVO,
  status: 'EM_ATENDIMENTO',
  responsavel: MARIA,
  assumidoEm: '2026-12-07T12:10:00.000Z',
}

const COM_LIGACAO: PedidoRetorno = {
  ...ASSUMIDO,
  ligacoes: 1,
  ultimaLigacao: { resultado: 'ATENDEU', em: '2026-12-07T18:02:00.000Z' },
}

const MENSAGEM_DE_EXEMPLO = 'Paciente atendido. Explicamos o horário de visitas e ele agradeceu o retorno.'

const ENCERRADO: PedidoRetorno = {
  ...COM_LIGACAO,
  status: 'RESOLVIDO',
  encerramento: {
    desfecho: 'CONTATO_FEITO',
    mensagem: MENSAGEM_DE_EXEMPLO,
    em: '2026-12-07T18:10:00.000Z',
    por: MARIA,
  },
}

const DETALHE: PedidoRetornoDetalhe = {
  ...ENCERRADO,
  historico: [
    {
      evento: 'ASSUMIU',
      statusAnterior: 'NOVO',
      statusNovo: 'EM_ATENDIMENTO',
      resultado: null,
      observacao: null,
      usuario: MARIA,
      em: '2026-12-07T12:10:00.000Z',
    },
    {
      evento: 'LIGACAO',
      statusAnterior: 'EM_ATENDIMENTO',
      statusNovo: 'EM_ATENDIMENTO',
      resultado: 'ATENDEU',
      observacao: 'Perguntou do horário de visitas e reclamou da espera na recepção.',
      usuario: MARIA,
      em: '2026-12-07T18:02:00.000Z',
    },
    {
      evento: 'ENCERROU',
      statusAnterior: 'EM_ATENDIMENTO',
      statusNovo: 'RESOLVIDO',
      resultado: null,
      observacao: MENSAGEM_DE_EXEMPLO,
      usuario: MARIA,
      em: '2026-12-07T18:10:00.000Z',
    },
  ],
}

const SO_A_OUVIDORIA = '(só o Super Admin e a Ouvidoria a têm; o Gestor e o Visualizador, não)'
const FORA_DO_SETOR = ', com a senha provisória ou num pedido de um setor que não é da pessoa.'

const NAO_ENCONTRADO: ErroDaRota = {
  codigo: 'NAO_ENCONTRADO',
  quando: 'o pedido não existe.',
  mensagem: MENSAGEM_PEDIDO_NAO_ENCONTRADO,
}

const SEM_VER: ErroDaRota = {
  codigo: 'SEM_PERMISSAO',
  quando: `sem a permissão \`contatos:ver\` ${SO_A_OUVIDORIA}${FORA_DO_SETOR}`,
  mensagem: MENSAGEM_FORA_DO_SETOR,
}

const SEM_GERENCIAR: ErroDaRota = {
  codigo: 'SEM_PERMISSAO',
  quando: `sem a permissão \`contatos:gerenciar\` ${SO_A_OUVIDORIA}${FORA_DO_SETOR}`,
  mensagem: MENSAGEM_FORA_DO_SETOR,
}

/** O que toda ação do atendimento faz, no fim da descrição de cada rota. */
const DE_TODA_ACAO =
  ' Grava a linha do histórico e a da auditoria, esta sem os textos, e devolve o pedido atualizado, no formato da ' +
  'lista. Exige `contatos:gerenciar`.'

export function documentarContatos(registry: OpenAPIRegistry) {
  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/contatos',
    tags: TAGS,
    summary: 'Pacientes que pediram retorno',
    description:
      'Os pedidos de retorno, do consentimento mais recente para o mais antigo, com o telefone mascarado e o ' +
      'atendimento: quem está com o pedido, as ligações e o encerramento. O período (`inicio` e `fim`, incluídos e ' +
      'opcionais) é comparado com a `base`, como no painel: o dia do atendimento, se o pedido não disser outra ' +
      'coisa, ou o dia do envio em Brasília. A fila é `status=NOVO,PENDENTE`, e os pedidos com quem pergunta, ' +
      `\`meus=true\`. ${POR_PAGINA_PADRAO} por página se o pedido não disser outro número; \`meta.total\` conta ` +
      'todas as páginas. Exige `contatos:ver`.',
    security: EXIGE_LOGIN,
    requisicao: listarContatos,
    respostas: {
      200: respostaJson('Os pedidos da página.', lista(pedidoRetornoSchema), {
        data: [
          NOVO,
          {
            ...ENCERRADO,
            id: 30,
            respostaId: 838,
            setor: 'Ambulatório',
            nps: 1,
            classificacao: 'BAIXISSIMA',
            comentario: null,
            telefoneMascarado: '•••• 7788',
          },
        ],
        meta: { pagina: 1, porPagina: POR_PAGINA_PADRAO, total: 2 },
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'data fora do formato AAAA-MM-DD ou que não existe; `fim` antes de `inicio`; ou `base`, `setorId`, ' +
          `\`status\`, \`meus\`, \`pagina\` ou \`porPagina\` (de 1 a ${POR_PAGINA_MAXIMO}) fora dos valores aceitos.`,
        detalhes: [{ campo: 'fim', mensagem: MENSAGENS_DOS_FILTROS.periodo }],
      },
      'NAO_AUTENTICADO',
      {
        codigo: 'SEM_PERMISSAO',
        quando: `sem a permissão \`contatos:ver\` ${SO_A_OUVIDORIA} ou com a senha provisória.`,
      },
    ],
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/contatos/{id}',
    tags: TAGS,
    summary: 'Um pedido de retorno, com o histórico do atendimento',
    description:
      'O pedido, no formato da lista, e cada passo do atendimento, do mais antigo para o mais recente: quem ' +
      'assumiu, as ligações, as devoluções e o encerramento, com o que foi escrito em cada um. Exige `contatos:ver`.',
    security: EXIGE_LOGIN,
    requisicao: buscarContato,
    respostas: {
      200: respostaJson('O pedido e o histórico.', envelope(pedidoRetornoDetalheSchema), { data: DETALHE }),
    },
    erros: ['NAO_AUTENTICADO', SEM_VER, NAO_ENCONTRADO],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/contatos/{id}/assumir',
    tags: TAGS,
    summary: 'Assume um pedido da fila',
    description:
      'O pedido `NOVO` ou `PENDENTE` passa a `EM_ATENDIMENTO`, com quem assumiu como responsável. De dois cliques ao ' +
      'mesmo tempo, um assume, e o outro recebe 409. Assumir de novo um pedido que já é da pessoa devolve 200 sem ' +
      `mudar nada. Sem corpo.${DE_TODA_ACAO}`,
    security: EXIGE_LOGIN,
    requisicao: assumirPedido,
    respostas: {
      200: respostaJson('O pedido, com quem o assumiu.', envelope(pedidoRetornoSchema), { data: ASSUMIDO }),
    },
    erros: [
      'NAO_AUTENTICADO',
      SEM_GERENCIAR,
      NAO_ENCONTRADO,
      {
        codigo: 'CONFLITO',
        quando: 'o pedido está com outra pessoa ou já foi encerrado.',
        mensagem: MENSAGENS_DO_ATENDIMENTO.jaAssumido(MARIA.nome),
      },
    ],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/contatos/{id}/ligacoes',
    tags: TAGS,
    summary: 'Registra uma tentativa de ligação',
    description:
      'Só o responsável pelo pedido, que continua `EM_ATENDIMENTO`. A `observacao` (como foi a conversa) é ' +
      `obrigatória quando a pessoa atendeu. A hora é a do servidor.${DE_TODA_ACAO}`,
    security: EXIGE_LOGIN,
    requisicao: registrarLigacao,
    respostas: {
      200: respostaJson('O pedido, com a ligação contada.', envelope(pedidoRetornoSchema), {
        data: COM_LIGACAO,
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'resultado fora dos aceitos, ou observação vazia, longa demais ou faltando quando a pessoa atendeu.',
        detalhes: [{ campo: 'observacao', mensagem: MENSAGENS_DO_CORPO.conversaObrigatoria }],
      },
      'NAO_AUTENTICADO',
      SEM_GERENCIAR,
      NAO_ENCONTRADO,
      {
        codigo: 'CONFLITO',
        quando: 'o pedido está na fila, com outra pessoa ou já foi encerrado.',
        mensagem: MENSAGENS_DO_ATENDIMENTO.assumaParaLigar,
      },
    ],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/contatos/{id}/devolver',
    tags: TAGS,
    summary: 'Devolve um pedido para a fila',
    description:
      'O responsável, ou o Super Admin em qualquer pedido `EM_ATENDIMENTO`. O pedido fica sem responsável: ' +
      '`PENDENTE` se já teve ligação registrada, `NOVO` se não teve. A `observacao` é opcional, e o corpo pode ser ' +
      `vazio.${DE_TODA_ACAO}`,
    security: EXIGE_LOGIN,
    requisicao: devolverPedido,
    respostas: {
      200: respostaJson('O pedido, de volta à fila.', envelope(pedidoRetornoSchema), {
        data: { ...COM_LIGACAO, status: 'PENDENTE', responsavel: null, assumidoEm: null },
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando: 'observação vazia ou longa demais.',
        detalhes: [{ campo: 'observacao', mensagem: MENSAGENS_DO_CORPO.observacaoVazia }],
      },
      'NAO_AUTENTICADO',
      SEM_GERENCIAR,
      NAO_ENCONTRADO,
      {
        codigo: 'CONFLITO',
        quando:
          'o pedido já está na fila, já foi encerrado ou, para quem não é Super Admin, está com outra pessoa.',
        mensagem: MENSAGENS_DO_ATENDIMENTO.comOutraPessoa(MARIA.nome),
      },
    ],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/contatos/{id}/encerrar',
    tags: TAGS,
    summary: 'Encerra um pedido, com o desfecho e a mensagem',
    description:
      'Só o responsável. `CONTATO_FEITO` exige pelo menos uma ligação `ATENDEU`; `SEM_CONTATO` e `NUMERO_ERRADO`, ' +
      'pelo menos uma ligação registrada, de qualquer pessoa. O pedido vai a `RESOLVIDO` e não aceita mais nenhuma ' +
      `ação.${DE_TODA_ACAO}`,
    security: EXIGE_LOGIN,
    requisicao: encerrarPedido,
    respostas: {
      200: respostaJson('O pedido encerrado.', envelope(pedidoRetornoSchema), { data: ENCERRADO }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'mensagem vazia ou longa demais, ou desfecho fora dos aceitos ou que as ligações registradas não sustentam.',
        detalhes: [{ campo: 'desfecho', mensagem: MENSAGENS_DO_DESFECHO.semContatoFeito }],
      },
      'NAO_AUTENTICADO',
      SEM_GERENCIAR,
      NAO_ENCONTRADO,
      {
        codigo: 'CONFLITO',
        quando: 'o pedido está na fila, com outra pessoa ou já foi encerrado.',
        mensagem: MENSAGENS_DO_ATENDIMENTO.encerrado,
      },
    ],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/contatos/{id}/revelar-telefone',
    tags: TAGS,
    summary: 'Mostra o número completo, para ligar',
    description:
      'Só para quem assumiu o pedido: quem vê o número é quem vai ligar. O Super Admin vê o de qualquer pedido. ' +
      'Decifra o telefone e registra na auditoria quem o viu e quando (`revelacao_de_telefone`), a cada vez que é ' +
      'chamado. A resposta não fica em cache (`Cache-Control: no-store`). Sem corpo. Exige `contatos:ver`.',
    security: EXIGE_LOGIN,
    requisicao: revelarTelefone,
    respostas: {
      200: respostaJson('O número completo.', envelope(telefoneReveladoSchema), {
        data: { telefone: '51999990042' },
      }),
    },
    erros: [
      'NAO_AUTENTICADO',
      SEM_VER,
      NAO_ENCONTRADO,
      {
        codigo: 'CONFLITO',
        quando: 'para quem não é Super Admin, o pedido está na fila, com outra pessoa ou já foi encerrado.',
        mensagem: MENSAGENS_DO_ATENDIMENTO.assumaParaVerOTelefone,
      },
    ],
  })
}
