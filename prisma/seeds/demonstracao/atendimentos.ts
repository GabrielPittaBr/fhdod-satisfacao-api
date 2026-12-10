import type {
  DesfechoDoRetorno,
  EventoDoRetorno,
  ResultadoDaLigacao,
  StatusRetorno,
} from '../../../src/shared/constants/status-de-retorno'
import { hojeEmBrasilia, somarDias } from '../../../src/shared/rules/calendario'
import { instanteEmBrasilia } from './historico'

// O atendimento dos pedidos de retorno da demonstração (ticket 32): cada pedido segue um roteiro inventado, com os
// mesmos passos e as mesmas regras da API, e a demonstração mostra os quatro status. Nenhum texto é de um paciente.

/** Quem atende na demonstração: a Ouvidoria e o Super Admin. */
export type QuemAtende = 'OUVIDORIA' | 'SUPER_ADMIN'

interface PassoDoRoteiro {
  evento: EventoDoRetorno
  quem: QuemAtende
  /** Quantos dias úteis depois do pedido. */
  dia: number
  /** `HH:mm` em Brasília. */
  hora: string
  resultado?: ResultadoDaLigacao
  desfecho?: DesfechoDoRetorno
  observacao?: string
}

type Roteiro = readonly PassoDoRoteiro[]

/** Na fila, sem ninguém ter pegado. */
const NA_FILA: Roteiro = []

/** Os pedidos mais recentes, do mais novo para o mais antigo: a fila e o que está em atendimento. */
const ROTEIROS_RECENTES: readonly Roteiro[] = [
  NA_FILA,
  [{ evento: 'ASSUMIU', quem: 'OUVIDORIA', dia: 1, hora: '08:40' }],
  NA_FILA,
  [
    { evento: 'ASSUMIU', quem: 'OUVIDORIA', dia: 1, hora: '09:05' },
    { evento: 'LIGACAO', quem: 'OUVIDORIA', dia: 1, hora: '09:12', resultado: 'NAO_ATENDEU' },
    { evento: 'LIGACAO', quem: 'OUVIDORIA', dia: 1, hora: '16:20', resultado: 'CAIXA_POSTAL' },
    {
      evento: 'DEVOLVEU',
      quem: 'OUVIDORIA',
      dia: 1,
      hora: '16:25',
      observacao: 'Tentei de manhã e à tarde. Melhor ligar depois das 18h.',
    },
  ],
  [
    { evento: 'ASSUMIU', quem: 'SUPER_ADMIN', dia: 1, hora: '10:30' },
    {
      evento: 'LIGACAO',
      quem: 'SUPER_ADMIN',
      dia: 1,
      hora: '10:36',
      resultado: 'ATENDEU',
      observacao: 'Contou que esperou sem informação. Fiquei de falar com o setor e ligar de novo.',
    },
  ],
  // Assumido por engano e devolvido sem ligação: volta a NOVO.
  [
    { evento: 'ASSUMIU', quem: 'SUPER_ADMIN', dia: 1, hora: '11:15' },
    { evento: 'DEVOLVEU', quem: 'SUPER_ADMIN', dia: 1, hora: '11:17', observacao: 'Assumi por engano.' },
  ],
  [
    { evento: 'ASSUMIU', quem: 'OUVIDORIA', dia: 2, hora: '13:30' },
    {
      evento: 'LIGACAO',
      quem: 'OUVIDORIA',
      dia: 2,
      hora: '13:34',
      resultado: 'ATENDEU',
      observacao: 'Estava no trabalho e pediu para ligarmos outro dia.',
    },
    { evento: 'DEVOLVEU', quem: 'OUVIDORIA', dia: 2, hora: '13:40' },
  ],
]

/** Os pedidos mais antigos, já encerrados: os roteiros se revezam. */
const ROTEIROS_ENCERRADOS: readonly Roteiro[] = [
  [
    { evento: 'ASSUMIU', quem: 'OUVIDORIA', dia: 1, hora: '08:50' },
    {
      evento: 'LIGACAO',
      quem: 'OUVIDORIA',
      dia: 1,
      hora: '08:58',
      resultado: 'ATENDEU',
      observacao: 'Perguntou do horário de visitas, que não tinham explicado.',
    },
    {
      evento: 'ENCERROU',
      quem: 'OUVIDORIA',
      dia: 1,
      hora: '09:10',
      desfecho: 'CONTATO_FEITO',
      observacao: 'Paciente atendido. Explicamos o horário de visitas e ele agradeceu o retorno.',
    },
  ],
  [
    { evento: 'ASSUMIU', quem: 'OUVIDORIA', dia: 1, hora: '10:05' },
    { evento: 'LIGACAO', quem: 'OUVIDORIA', dia: 1, hora: '10:09', resultado: 'NAO_ATENDEU' },
    {
      evento: 'LIGACAO',
      quem: 'OUVIDORIA',
      dia: 2,
      hora: '14:20',
      resultado: 'ATENDEU',
      observacao: 'Reclamou da demora. Expliquei como funciona a ordem de atendimento.',
    },
    {
      evento: 'ENCERROU',
      quem: 'OUVIDORIA',
      dia: 2,
      hora: '14:35',
      desfecho: 'CONTATO_FEITO',
      observacao: 'Pedimos desculpas pela espera e passamos o relato para a coordenação do setor.',
    },
  ],
  [
    { evento: 'ASSUMIU', quem: 'OUVIDORIA', dia: 1, hora: '09:20' },
    { evento: 'LIGACAO', quem: 'OUVIDORIA', dia: 1, hora: '09:24', resultado: 'CAIXA_POSTAL' },
    { evento: 'LIGACAO', quem: 'OUVIDORIA', dia: 2, hora: '15:10', resultado: 'NAO_ATENDEU' },
    { evento: 'LIGACAO', quem: 'OUVIDORIA', dia: 3, hora: '11:45', resultado: 'NAO_ATENDEU' },
    {
      evento: 'ENCERROU',
      quem: 'OUVIDORIA',
      dia: 3,
      hora: '11:50',
      desfecho: 'SEM_CONTATO',
      observacao: 'Três tentativas em dias e horários diferentes, sem resposta.',
    },
  ],
  // Passou de uma pessoa para a outra pela fila.
  [
    { evento: 'ASSUMIU', quem: 'OUVIDORIA', dia: 1, hora: '16:00' },
    { evento: 'LIGACAO', quem: 'OUVIDORIA', dia: 1, hora: '16:05', resultado: 'NAO_ATENDEU' },
    {
      evento: 'DEVOLVEU',
      quem: 'OUVIDORIA',
      dia: 1,
      hora: '17:00',
      observacao: 'Entro de folga amanhã. Falta tentar de novo.',
    },
    { evento: 'ASSUMIU', quem: 'SUPER_ADMIN', dia: 2, hora: '09:30' },
    {
      evento: 'LIGACAO',
      quem: 'SUPER_ADMIN',
      dia: 2,
      hora: '09:38',
      resultado: 'ATENDEU',
      observacao: 'Contou que o quarto estava frio. Já foi resolvido com a manutenção.',
    },
    {
      evento: 'ENCERROU',
      quem: 'SUPER_ADMIN',
      dia: 2,
      hora: '09:45',
      desfecho: 'CONTATO_FEITO',
      observacao: 'Avisamos que o aquecimento foi consertado. A pessoa ficou satisfeita com o retorno.',
    },
  ],
  [
    { evento: 'ASSUMIU', quem: 'OUVIDORIA', dia: 2, hora: '13:15' },
    {
      evento: 'LIGACAO',
      quem: 'OUVIDORIA',
      dia: 2,
      hora: '13:18',
      resultado: 'NUMERO_ERRADO',
      observacao: 'Quem atendeu não conhece o paciente.',
    },
    {
      evento: 'ENCERROU',
      quem: 'OUVIDORIA',
      dia: 2,
      hora: '13:22',
      desfecho: 'NUMERO_ERRADO',
      observacao: 'O número é de outra pessoa, e não há outro contato na avaliação.',
    },
  ],
]

/** Um passo já com o instante e os status, pronto para o histórico. */
export interface PassoGerado {
  evento: EventoDoRetorno
  quem: QuemAtende
  statusAnterior: StatusRetorno
  statusNovo: StatusRetorno
  resultado: ResultadoDaLigacao | null
  observacao: string | null
  em: Date
}

/** Um pedido como o atendimento o deixou. */
export interface AtendimentoGerado {
  status: StatusRetorno
  responsavel: QuemAtende | null
  assumidoEm: Date | null
  encerramento: { desfecho: DesfechoDoRetorno; mensagem: string; em: Date } | null
  passos: PassoGerado[]
}

/** O dia `AAAA-MM-DD` depois de `dias` dias úteis. */
function diaUtilDepois(dia: string, dias: number): string {
  let atual = dia
  for (let faltam = dias; faltam > 0;) {
    atual = somarDias(atual, 1)
    if (![0, 6].includes(new Date(`${atual}T00:00:00Z`).getUTCDay())) faltam--
  }
  return atual
}

/**
 * O instante de cada passo, nos dias úteis depois do pedido. Num pedido recente demais para o roteiro caber até
 * `agora`, os passos se espalham, na mesma ordem, entre o pedido e agora: nada fica no futuro.
 */
function instantesDosPassos(roteiro: Roteiro, pedidoEm: Date, agora: Date): Date[] {
  const diaDoPedido = hojeEmBrasilia(pedidoEm)
  const instantes = roteiro.map(({ dia, hora }) => {
    const [horas = 0, minutos = 0] = hora.split(':').map(Number)
    return instanteEmBrasilia(diaUtilDepois(diaDoPedido, dia), horas * 60 + minutos)
  })
  if (instantes.every((instante) => instante < agora)) return instantes
  const intervalo = (agora.getTime() - pedidoEm.getTime()) / (roteiro.length + 1)
  return roteiro.map((_, indice) => new Date(Math.floor(pedidoEm.getTime() + intervalo * (indice + 1))))
}

/** Aplica o roteiro passo a passo, com os status que a API daria. */
function aplicar(roteiro: Roteiro, pedidoEm: Date, agora: Date): AtendimentoGerado {
  const instantes = instantesDosPassos(roteiro, pedidoEm, agora)
  const pedido: AtendimentoGerado = {
    status: 'NOVO',
    responsavel: null,
    assumidoEm: null,
    encerramento: null,
    passos: [],
  }
  for (const [indice, { evento, quem, resultado, desfecho, observacao }] of roteiro.entries()) {
    const em = instantes[indice]!
    const statusAnterior = pedido.status
    if (evento === 'ASSUMIU') {
      pedido.status = 'EM_ATENDIMENTO'
      pedido.responsavel = quem
      pedido.assumidoEm = em
    } else if (evento === 'DEVOLVEU') {
      pedido.status = pedido.passos.some((passo) => passo.evento === 'LIGACAO') ? 'PENDENTE' : 'NOVO'
      pedido.responsavel = null
      pedido.assumidoEm = null
    } else if (evento === 'ENCERROU') {
      pedido.status = 'RESOLVIDO'
      pedido.encerramento = { desfecho: desfecho!, mensagem: observacao!, em }
    }
    pedido.passos.push({
      evento,
      quem,
      statusAnterior,
      statusNovo: pedido.status,
      resultado: resultado ?? null,
      observacao: observacao ?? null,
      em,
    })
  }
  return pedido
}

/**
 * O atendimento de cada pedido, na ordem em que vieram: os mais recentes ficam na fila ou em atendimento, e os outros,
 * encerrados. Os mesmos pedidos, no mesmo instante, dão sempre o mesmo atendimento.
 */
export function gerarAtendimentos(pedidos: readonly { em: Date }[], agora: Date): AtendimentoGerado[] {
  const doMaisRecente = pedidos
    .map(({ em }, indice) => ({ em, indice }))
    .sort((a, b) => b.em.getTime() - a.em.getTime() || b.indice - a.indice)
  const atendimentos: AtendimentoGerado[] = []
  for (const [posicao, { em, indice }] of doMaisRecente.entries()) {
    const roteiro =
      ROTEIROS_RECENTES[posicao] ??
      ROTEIROS_ENCERRADOS[(posicao - ROTEIROS_RECENTES.length) % ROTEIROS_ENCERRADOS.length]!
    atendimentos[indice] = aplicar(roteiro, em, agora)
  }
  return atendimentos
}
