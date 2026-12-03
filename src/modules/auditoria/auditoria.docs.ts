import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'
import { documentarRota, EXIGE_LOGIN, respostaJson } from '../../shared/http/documentacao'
import { MENSAGENS_DOS_FILTROS } from '../../shared/http/filtros-do-painel'
import { POR_PAGINA_MAXIMO, POR_PAGINA_PADRAO } from '../../shared/http/pagination'
import { envelope, lista } from '../../shared/http/respond'
import { MENSAGEM_FORA_DO_SETOR } from '../../shared/security/acesso'
import {
  acaoRegistradaSchema,
  listarAuditoria,
  pessoaDaAuditoriaSchema,
  type AcaoRegistrada,
  type PessoaDaAuditoria,
} from './auditoria.schemas'

const TAGS = ['Auditoria']

const ACOES: AcaoRegistrada[] = [
  {
    id: 912,
    criadoEm: '2026-11-28T13:42:10.000Z',
    acao: 'edicao_de_pergunta',
    autor: { id: 7, nome: 'Carla Mendes', perfil: 'GESTOR' },
    alvo: { tipo: 'pergunta', id: 41, nome: 'Como você avalia o tempo de espera para o exame?' },
    setores: [{ id: 3, nome: 'Raio-X' }],
    mudancas: [
      {
        campo: 'texto',
        antes: 'Como foi a espera?',
        depois: 'Como você avalia o tempo de espera para o exame?',
      },
      { campo: 'categoria', antes: 'Recepção', depois: 'Tempo de Espera' },
    ],
    exportacao: null,
    ip: '203.0.113.25',
  },
  {
    id: 905,
    criadoEm: '2026-11-28T12:05:44.000Z',
    acao: 'exportacao_de_resumo',
    autor: { id: 7, nome: 'Carla Mendes', perfil: 'GESTOR' },
    alvo: null,
    setores: [{ id: 3, nome: 'Raio-X' }],
    mudancas: [],
    exportacao: {
      filtros: {
        inicio: '2026-11-01',
        fim: '2026-11-27',
        base: 'ATENDIMENTO',
        setor: { id: 3, nome: 'Raio-X' },
        turno: null,
        canal: null,
      },
      respostas: 218,
      comTelefones: false,
      telefones: null,
    },
    ip: '203.0.113.25',
  },
  {
    id: 901,
    criadoEm: '2026-11-28T11:58:02.000Z',
    acao: 'login',
    autor: { id: 7, nome: 'Carla Mendes', perfil: 'GESTOR' },
    alvo: { tipo: 'usuario', id: 7, nome: 'Carla Mendes' },
    setores: [],
    mudancas: [],
    exportacao: null,
    ip: '203.0.113.25',
  },
]

const PESSOAS: PessoaDaAuditoria[] = [
  { id: 7, nome: 'Carla Mendes' },
  { id: 12, nome: 'João Pereira' },
]

const ACESSO =
  'Exige `auditoria:ver`: o Super Admin e o Gestor; a Ouvidoria e o Visualizador recebem 403. O Super Admin vê ' +
  'todas as ações; o Gestor, as das pessoas que tinham um dos seus setores no momento da ação, ele incluído, ' +
  'desde que a ação não envolva setor fora dos dele (as ações do Super Admin e da Ouvidoria, que não têm setor ' +
  'ligado, não aparecem). O Gestor sem setor recebe a lista vazia.'

export function documentarAuditoria(registry: OpenAPIRegistry) {
  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/auditoria',
    tags: TAGS,
    summary: 'Registro de ações: quem fez, o quê, sobre o quê, o que mudou e quando',
    description:
      'Da ação mais recente para a mais antiga. Os filtros são opcionais: o período em dias do horário de ' +
      'Brasília, quem fez, a ação e o setor. ' +
      `${POR_PAGINA_PADRAO} por página se o pedido não disser outro número; \`meta.total\` conta todas as ` +
      'páginas. Os nomes vêm resolvidos, como estão hoje; os códigos (perfil, tipo de pergunta, canal) ' +
      'continuam códigos. O `ip` só vem para o Super Admin. Ler o registro não grava linha nova. ' +
      ACESSO,
    security: EXIGE_LOGIN,
    requisicao: listarAuditoria,
    respostas: {
      200: respostaJson('As ações da página.', lista(acaoRegistradaSchema), {
        data: ACOES,
        meta: { pagina: 1, porPagina: POR_PAGINA_PADRAO, total: 57 },
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'data fora do formato AAAA-MM-DD ou que não existe; `fim` antes de `inicio`; ou `usuarioId`, ' +
          `\`acao\`, \`setorId\`, \`pagina\` ou \`porPagina\` (de 1 a ${POR_PAGINA_MAXIMO}) fora dos valores aceitos.`,
        detalhes: [{ campo: 'fim', mensagem: MENSAGENS_DOS_FILTROS.periodo }],
      },
      'NAO_AUTENTICADO',
      {
        codigo: 'SEM_PERMISSAO',
        quando:
          'sem a permissão `auditoria:ver` (a Ouvidoria e o Visualizador não a têm), num `setorId` que não é ' +
          'do Gestor ou com a senha provisória.',
        mensagem: MENSAGEM_FORA_DO_SETOR,
      },
    ],
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/auditoria/pessoas',
    tags: TAGS,
    summary: 'Quem aparece no registro, para o filtro "Quem fez"',
    description:
      'Os autores das ações que a pessoa logada pode ver, em ordem alfabética, com o ID e o nome. O Gestor não ' +
      `tem acesso a \`/usuarios\`, por isso a lista sai daqui. ${ACESSO}`,
    security: EXIGE_LOGIN,
    respostas: {
      200: respostaJson('As pessoas, em ordem alfabética.', envelope(z.array(pessoaDaAuditoriaSchema)), {
        data: PESSOAS,
      }),
    },
    erros: [
      'NAO_AUTENTICADO',
      {
        codigo: 'SEM_PERMISSAO',
        quando:
          'sem a permissão `auditoria:ver` (a Ouvidoria e o Visualizador não a têm) ou com a senha provisória.',
      },
    ],
  })
}
