import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import {
  documentarRota,
  EXIGE_LOGIN,
  respostaArquivo,
  respostaJson,
  type ErroDaRota,
} from '../../shared/http/documentacao'
import { envelope, lista } from '../../shared/http/respond'
import { TIPO_XLSX } from '../exportacao/exportacao.schemas'
import { LINHAS_MAXIMAS, MENSAGENS_DA_LEITURA, TAMANHO_MAXIMO_DO_ARQUIVO } from './escalas.leitura'
import { NOME_DO_MODELO } from './escalas.modelo'
import {
  confirmarEscala,
  escalaConfirmadaSchema,
  escalaSchema,
  importarEscala,
  listarEscalas,
  MENSAGEM_ESCALA_JA_CONFIRMADA,
  MENSAGEM_ESCALA_NAO_ENCONTRADA,
  MENSAGEM_PREVIA_DESATUALIZADA,
  MENSAGENS_DA_CONFIRMACAO,
  previaSchema,
  TIPOS_DO_ARQUIVO,
  type Escala,
  type PreviaDaEscala,
} from './escalas.schemas'

const TAGS = ['Escalas']

const SEM_PERMISSAO = {
  codigo: 'SEM_PERMISSAO',
  quando: 'sem a permissão `escalas:gerenciar` (o Super Admin e o Gestor a têm) ou com a senha provisória.',
} as const

const PERFIS =
  'O Super Admin e o Gestor (`escalas:gerenciar`). O Gestor importa só as linhas dos seus setores, e as outras ' +
  'ficam de fora, com um aviso; a prévia dele não propõe mudanças nos turnos nem nos setores.'

const ESCALA_DE_EXEMPLO: Escala = {
  id: 3,
  tipo: 'SEMANAL',
  status: 'CONFIRMADA',
  vigenteDesde: '2026-12-07',
  vigenteAte: null,
  arquivoNome: 'escala-dezembro.xlsx',
  setores: [
    { id: 1, nome: 'Internação' },
    { id: 2, nome: 'Pronto Atendimento' },
  ],
  plantoes: 12,
  importadoPor: { id: 1, nome: 'Administração' },
  importadoEm: '2026-12-03T18:20:00.000Z',
  confirmadoEm: '2026-12-03T18:22:00.000Z',
}

const PREVIA_DE_EXEMPLO: PreviaDaEscala = {
  id: 3,
  arquivoNome: 'escala-dezembro.xlsx',
  tipo: 'SEMANAL',
  importadoEm: '2026-12-03T18:20:00.000Z',
  periodo: { vigenteDesde: null, vigenteAte: null },
  resumo: {
    linhas: 10,
    linhasComProblema: 1,
    plantoes: 11,
    profissionaisNovos: 6,
    profissionaisExistentes: 0,
    setores: [
      {
        id: 1,
        nome: 'Internação',
        plantoes: 5,
        turnos: [
          { id: 1, nome: 'Manhã', plantoes: 3 },
          { id: 2, nome: 'Tarde', plantoes: 2 },
        ],
      },
      {
        id: null,
        nome: 'UTI Adulto',
        plantoes: 6,
        turnos: [{ id: 3, nome: 'Noite', plantoes: 6 }],
      },
    ],
  },
  propostas: {
    turnos: [
      {
        chave: 'turno-1',
        tipo: 'AJUSTAR',
        turnoId: 1,
        nome: 'Manhã',
        sistema: { inicio: '07:00', fim: '13:00' },
        planilha: { inicio: '07:00', fim: '12:00' },
        linhas: 3,
      },
    ],
    setoresNovos: [
      {
        chave: 'utiadulto',
        nome: 'UTI Adulto',
        unidade: 'Unidade de Terapia Intensiva',
        descricao: 'Leitos de terapia intensiva para adultos.',
        linhas: 6,
        sugestao: { acao: 'CRIAR', setorId: null, nome: null },
      },
    ],
    setoresAusentes: [{ setorId: 4, nome: 'Raio-X' }],
  },
  profissionais: {
    novos: [{ id: null, nome: 'Carla Menezes', funcao: 'Enfermeira', registro: 'COREN-RS 000101' }],
    existentes: [],
  },
  problemas: [{ linha: 7, mensagem: 'Sem o profissional.' }],
  avisos: [
    { linha: 4, mensagem: 'Nesta linha, a Manhã vai das 07:00 às 13:00, e nas outras, das 07:00 às 12:00.' },
  ],
}

const ARQUIVO_INVALIDO: ErroDaRota = {
  codigo: 'VALIDACAO',
  quando:
    `o corpo vazio ou com outro \`Content-Type\`; o arquivo que não é \`.xlsx\` ou que não abre; acima de ` +
    `${TAMANHO_MAXIMO_DO_ARQUIVO.toUpperCase()}; sem a aba da escala (as colunas obrigatórias na primeira linha); ` +
    `sem nenhuma linha preenchida ou com mais de ${LINHAS_MAXIMAS.toLocaleString('pt-BR')}. A mensagem vem no ` +
    'topo e no campo `arquivo`.',
  mensagem: MENSAGENS_DA_LEITURA.naoEXlsx,
  detalhes: [{ campo: 'arquivo', mensagem: MENSAGENS_DA_LEITURA.naoEXlsx }],
}

export function documentarEscalas(registry: OpenAPIRegistry) {
  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/escalas',
    tags: TAGS,
    summary: 'Escalas importadas',
    description:
      'As escalas confirmadas que têm algum setor da pessoa e os rascunhos que ela importou e não confirmou, da ' +
      `importação mais recente para a mais antiga. ${PERFIS} Os setores de cada escala vêm só os da pessoa.`,
    security: EXIGE_LOGIN,
    requisicao: listarEscalas,
    respostas: {
      200: respostaJson('Uma página das escalas.', lista(escalaSchema), {
        data: [ESCALA_DE_EXEMPLO],
        meta: { pagina: 1, porPagina: 20, total: 1 },
      }),
    },
    erros: ['NAO_AUTENTICADO', SEM_PERMISSAO],
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/escalas/modelo.xlsx',
    tags: TAGS,
    summary: 'Modelo da planilha de escala',
    description:
      'O modelo básico, para quem não tem planilha: a aba Escala, com as oito colunas (Dia da semana, Turno, ' +
      'Início, Término, Setor, Profissional, Função e Registro) e as listas dos dias e dos turnos, e a aba ' +
      'Leia-me, com o passo a passo. É o de `docs/modelos/escala-modelo.xlsx`, sem as linhas do exemplo.',
    security: EXIGE_LOGIN,
    respostas: { 200: respostaArquivo('O modelo da planilha.', TIPO_XLSX, NOME_DO_MODELO) },
    erros: ['NAO_AUTENTICADO', SEM_PERMISSAO],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/escalas/importar',
    tags: TAGS,
    summary: 'Lê a planilha de escala e devolve a prévia',
    description:
      'Recebe a planilha como o hospital a mantém (`docs/escalas.md`) e devolve a prévia: os plantões por setor e ' +
      'turno, os profissionais novos e os que já existem, as mudanças propostas nos turnos e nos setores e os ' +
      'problemas de cada linha. Nada muda nos turnos, nos setores nem nas avaliações: a API grava só um rascunho ' +
      'com a prévia, que a confirmação usa. A aba da escala e as colunas são achadas pelo nome da primeira linha, ' +
      'sem diferença de maiúsculas, acentos e espaços; o horário vale como texto (`07:00`) ou como hora do Excel. ' +
      `O arquivo é lido na memória e não fica guardado. ${PERFIS} A importação vai para o registro de ações.`,
    security: EXIGE_LOGIN,
    requisicao: importarEscala,
    arquivo: {
      tipos: TIPOS_DO_ARQUIVO,
      descricao: `A planilha \`.xlsx\`, o próprio arquivo no corpo, com até ${TAMANHO_MAXIMO_DO_ARQUIVO.toUpperCase()}.`,
    },
    respostas: {
      201: respostaJson('A prévia, com o ID do rascunho.', envelope(previaSchema), {
        data: PREVIA_DE_EXEMPLO,
      }),
    },
    erros: [ARQUIVO_INVALIDO, 'NAO_AUTENTICADO', SEM_PERMISSAO],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/escalas/{id}/confirmar',
    tags: TAGS,
    summary: 'Confirma a escala com as mudanças escolhidas',
    description:
      'Aplica as mudanças escolhidas e grava a escala numa transação só: os turnos ajustados e criados, os setores ' +
      'criados (desativados) ou desativados, os profissionais, os plantões e o vínculo das avaliações dos dias da ' +
      'escala com a equipe do plantão. A proposta que não vier no corpo vale como sugerida; a desativação de um ' +
      'setor, só se vier. As linhas com problema ficam de fora, e o resto é gravado. Na escala semanal, ela vale a ' +
      'partir de `vigenteDesde` (o padrão é hoje); na com datas, nos dias dela. Importar de novo cria outra escala, ' +
      'sem apagar a anterior: para cada setor e dia, vale a confirmada mais recente que cobre o dia. Só quem ' +
      'importou confirma. A confirmação e cada mudança nos turnos e nos setores vão para o registro de ações.',
    security: EXIGE_LOGIN,
    requisicao: confirmarEscala,
    respostas: {
      200: respostaJson('A escala gravada.', envelope(escalaConfirmadaSchema), {
        data: { ...ESCALA_DE_EXEMPLO, linhasDeFora: 1, avaliacoesVinculadas: 48 },
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'uma chave que não está na prévia, um setor para juntar que não existe, um setor para desativar que a ' +
          'prévia não mostrou como fora da planilha, juntar a um setor que vai ser desativado, `vigenteDesde` ' +
          'fora do formato ou na escala com datas, ou nenhuma linha para gravar.',
        detalhes: [{ campo: 'turnos.0.chave', mensagem: MENSAGENS_DA_CONFIRMACAO.chaveDesconhecida }],
      },
      'NAO_AUTENTICADO',
      SEM_PERMISSAO,
      {
        codigo: 'NAO_ENCONTRADO',
        quando: 'não existe escala com este ID, ou ela foi importada por outra pessoa.',
        mensagem: MENSAGEM_ESCALA_NAO_ENCONTRADA,
      },
      {
        codigo: 'CONFLITO',
        quando: `a escala já foi confirmada ("${MENSAGEM_ESCALA_JA_CONFIRMADA}"), ou os turnos ou os setores mudaram depois da prévia.`,
        mensagem: MENSAGEM_PREVIA_DESATUALIZADA,
      },
    ],
  })
}
