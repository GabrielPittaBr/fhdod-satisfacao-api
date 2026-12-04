import type { LinhaDaPlanilha, PlanilhaLida } from './escalas.leitura'
import { minutosDaHora, normalizar, normalizarRegistro } from './escalas.texto'

// O que a planilha lida vira no sistema (docs/escalas.md, seções 3 a 5): as mudanças propostas nos turnos e nos
// setores, os plantões de cada linha, os profissionais e os problemas. É uma conta só, sem banco: a prévia a faz
// com as escolhas padrão, e a confirmação a refaz com as escolhas de quem importa, sobre o sistema de agora.

export interface TurnoDoSistema {
  id: number
  nome: string
  horaInicio: string
  horaFim: string
}

export interface SetorDoSistema {
  id: number
  nome: string
  slug: string
  ativo: boolean
}

export interface ProfissionalDoSistema {
  id: number
  nome: string
  registro: string | null
}

/** O sistema de agora e quem importa. */
export interface Contexto {
  turnos: TurnoDoSistema[]
  setores: SetorDoSistema[]
  profissionais: ProfissionalDoSistema[]
  /** Os setores de quem importa, ou `null` quando enxerga todos. */
  setorIds: readonly number[] | null
  /** Recebe as propostas de turnos (`turnos:gerenciar`) e de setores (`setores:gerenciar`): só o Super Admin. */
  propoeTurnos: boolean
  propoeSetores: boolean
}

export interface Horario {
  inicio: string
  fim: string
}

export type PropostaDeTurno =
  | {
      chave: string
      tipo: 'AJUSTAR'
      turnoId: number
      nome: string
      sistema: Horario
      planilha: Horario
      linhas: number
    }
  | { chave: string; tipo: 'CRIAR'; nome: string; planilha: Horario; linhas: number }

export type DestinoDoSetor =
  { acao: 'CRIAR' } | { acao: 'JUNTAR'; setorId: number } | { acao: 'DEIXAR_DE_FORA' }

export interface PropostaDeSetor {
  chave: string
  /** O nome como está na planilha. */
  nome: string
  unidade: string | null
  descricao: string | null
  /** As linhas da planilha com este setor. */
  linhas: number
  /** Juntar ao setor com o nome da unidade da aba Setores; senão, criar. */
  sugestao: { acao: 'CRIAR' } | { acao: 'JUNTAR'; setorId: number; nome: string }
}

export interface SetorAusente {
  setorId: number
  nome: string
}

export interface Propostas {
  turnos: PropostaDeTurno[]
  setoresNovos: PropostaDeSetor[]
  /** Os setores ativos do sistema que não aparecem na planilha: dá para desativá-los, e o padrão é manter. */
  setoresAusentes: SetorAusente[]
}

/** O que quem importa escolheu: sem uma escolha, vale a sugestão (aplicar o turno, a sugestão do setor, manter). */
export interface Escolhas {
  turnos?: ReadonlyMap<string, boolean>
  setoresNovos?: ReadonlyMap<string, DestinoDoSetor>
  desativarSetores?: ReadonlySet<number>
}

/** O setor de um plantão: um que existe ou um que a confirmação cria, pela chave da proposta. */
export type SetorDoPlantao = { id: number } | { chave: string }
export type TurnoDoPlantao = { id: number } | { chave: string }

export interface PlantaoPlanejado {
  linha: number
  setor: SetorDoPlantao
  turno: TurnoDoPlantao
  diaDaSemana: number | null
  data: string | null
  inicio: string
  fim: string
  /** A chave da pessoa, em `pessoas`. */
  pessoa: string
  funcao: string | null
}

export interface PessoaPlanejada {
  chave: string
  nome: string
  registro: string | null
  funcao: string | null
  /** O profissional que já existe, ou `null` para um novo. */
  profissionalId: number | null
}

export interface Problema {
  linha: number
  mensagem: string
}

export interface Aviso {
  linha: number | null
  mensagem: string
}

export interface Plano {
  propostas: Propostas
  plantoes: PlantaoPlanejado[]
  pessoas: PessoaPlanejada[]
  /** As linhas que ficam de fora, uma mensagem por problema. */
  problemas: Problema[]
  avisos: Aviso[]
  /** Quantas linhas da planilha ficam de fora por problema (as de fora do escopo do Gestor não contam). */
  linhasComProblema: number
}

// ---------- Horários ----------

const DIA = 1440

/** O intervalo em minutos, com o fim depois do início: o que passa da meia-noite termina no dia seguinte. */
function intervalo({ inicio, fim }: Horario): [number, number] {
  const de = minutosDaHora(inicio)
  let ate = minutosDaHora(fim)
  if (ate <= de) ate += DIA
  return [de, ate]
}

/** O plantão cobre o turno inteiro: das 07:00 às 19:00 cobre a Manhã e a Tarde; das 19:00 às 07:00, a Noite. */
function cobre(plantao: Horario, turno: Horario): boolean {
  const [de, ate] = intervalo(plantao)
  const [inicioDoTurno, fimDoTurno] = intervalo(turno)
  return [0, DIA].some(
    (deslocamento) => inicioDoTurno + deslocamento >= de && fimDoTurno + deslocamento <= ate,
  )
}

function mesmoHorario(a: Horario, b: Horario): boolean {
  return a.inicio === b.inicio && a.fim === b.fim
}

/** O horário que mais aparece; no empate, o que apareceu primeiro. */
function horarioMaisComum(horarios: Horario[]): Horario | undefined {
  const contagem = new Map<string, { horario: Horario; vezes: number }>()
  for (const horario of horarios) {
    const chave = `${horario.inicio}-${horario.fim}`
    const atual = contagem.get(chave)
    if (atual) atual.vezes += 1
    else contagem.set(chave, { horario: { inicio: horario.inicio, fim: horario.fim }, vezes: 1 })
  }
  let maisComum: { horario: Horario; vezes: number } | undefined
  for (const item of contagem.values()) if (!maisComum || item.vezes > maisComum.vezes) maisComum = item
  return maisComum?.horario
}

function textoDoHorario({ inicio, fim }: Horario): string {
  return `das ${inicio} às ${fim}`
}

// ---------- Turnos e setores pelo nome ----------

/** O turno pelo nome, sem diferença de maiúsculas e acentos, ou pela inicial, quando só um começa com ela. */
function turnoPeloNome(nome: string, turnos: TurnoDoSistema[]): TurnoDoSistema | undefined {
  const normalizado = normalizar(nome)
  if (!normalizado) return undefined
  const peloNome = turnos.find((turno) => normalizar(turno.nome) === normalizado)
  if (peloNome || normalizado.length > 1) return peloNome
  const pelaInicial = turnos.filter((turno) => normalizar(turno.nome).startsWith(normalizado))
  return pelaInicial.length === 1 ? pelaInicial[0] : undefined
}

/** O setor pelo nome (ou pelo endereço), sem diferença de maiúsculas, acentos e espaços. */
function setorPeloNome(nome: string, setores: SetorDoSistema[]): SetorDoSistema | undefined {
  const normalizado = normalizar(nome)
  return (
    setores.find((setor) => normalizar(setor.nome) === normalizado) ??
    setores.find((setor) => normalizar(setor.slug) === normalizado)
  )
}

function horarioDoTurno({ horaInicio, horaFim }: TurnoDoSistema): Horario {
  return { inicio: horaInicio, fim: horaFim }
}

/** As linhas lidas inteiras, com o horário: as outras ficam de fora pelos problemas de leitura. */
type LinhaLida = LinhaDaPlanilha & { inicio: string; fim: string }

function lidaInteira(linha: LinhaDaPlanilha): linha is LinhaLida {
  return linha.problemas.length === 0 && linha.inicio !== null && linha.fim !== null
}

// ---------- As propostas ----------

/** O plantão que cobre mais de um turno do sistema não conta no horário de cada turno. */
function cobreVarios(linha: Horario, turnos: TurnoDoSistema[]): boolean {
  return turnos.filter((turno) => cobre(linha, horarioDoTurno(turno))).length > 1
}

/**
 * As propostas de turnos (seção 3) e os avisos dos horários: o horário de cada turno é o que mais aparece nas linhas
 * dele, sem os plantões de mais de um turno; diferente do sistema, vira a proposta de ajuste. O turno que o sistema
 * não tem, numa linha que não cobre nenhum turno inteiro, vira a proposta de um turno novo.
 */
function proporTurnos(linhas: LinhaLida[], contexto: Contexto) {
  const { turnos } = contexto
  const propostas: PropostaDeTurno[] = []
  const avisos: Aviso[] = []

  for (const turno of turnos) {
    const doTurno = linhas.filter(
      (linha) => turnoPeloNome(linha.turno, turnos)?.id === turno.id && !cobreVarios(linha, turnos),
    )
    const planilha = horarioMaisComum(doTurno)
    if (!planilha) continue
    for (const linha of doTurno) {
      if (mesmoHorario(linha, planilha)) continue
      avisos.push({
        linha: linha.linha,
        mensagem:
          `Nesta linha, a ${turno.nome} vai ${textoDoHorario(linha)}, e nas outras, ` +
          `${textoDoHorario(planilha)}.`,
      })
    }
    const sistema = horarioDoTurno(turno)
    if (mesmoHorario(planilha, sistema)) continue
    const linhasDoTurno = doTurno.filter((linha) => mesmoHorario(linha, planilha)).length
    if (contexto.propoeTurnos) {
      propostas.push({
        chave: `turno-${turno.id}`,
        tipo: 'AJUSTAR',
        turnoId: turno.id,
        nome: turno.nome,
        sistema,
        planilha,
        linhas: linhasDoTurno,
      })
    } else {
      avisos.push({
        linha: null,
        mensagem:
          `Na planilha, a ${turno.nome} vai ${textoDoHorario(planilha)}; no sistema, ${textoDoHorario(sistema)}. ` +
          'Só o Super Admin ajusta os turnos.',
      })
    }
  }

  if (contexto.propoeTurnos) {
    const novos = new Map<string, { nome: string; linhas: LinhaLida[] }>()
    for (const linha of linhas) {
      const chave = normalizar(linha.turno)
      if (!chave || turnoPeloNome(linha.turno, turnos)) continue
      if (turnos.some((turno) => cobre(linha, horarioDoTurno(turno)))) continue
      const grupo = novos.get(chave)
      if (grupo) grupo.linhas.push(linha)
      else novos.set(chave, { nome: linha.turno, linhas: [linha] })
    }
    for (const [chave, { nome, linhas: doTurno }] of novos) {
      const planilha = horarioMaisComum(doTurno)
      if (!planilha) continue
      propostas.push({ chave: `novo-${chave}`, tipo: 'CRIAR', nome, planilha, linhas: doTurno.length })
    }
  }
  return { propostas, avisos }
}

/**
 * As propostas de setores (seção 4): o setor da planilha que o sistema não tem, com a sugestão de juntá-lo ao setor
 * com o nome da unidade dele na aba Setores, ou de criá-lo; e os setores ativos que não aparecem na planilha.
 */
function proporSetores(linhas: LinhaLida[], planilha: PlanilhaLida, contexto: Contexto) {
  const { setores } = contexto
  const novos = new Map<string, PropostaDeSetor>()
  const presentes = new Set<number>()
  for (const linha of linhas) {
    const existente = setorPeloNome(linha.setor, setores)
    if (existente) {
      presentes.add(existente.id)
      continue
    }
    const chave = normalizar(linha.setor)
    const atual = novos.get(chave)
    if (atual) {
      atual.linhas += 1
      continue
    }
    const daAba = planilha.setores.find((setor) => normalizar(setor.nome) === chave)
    const unidade = daAba?.unidade ? setorPeloNome(daAba.unidade, setores) : undefined
    novos.set(chave, {
      chave,
      nome: linha.setor,
      unidade: daAba?.unidade ?? null,
      descricao: daAba?.descricao ?? null,
      linhas: 1,
      sugestao: unidade ? { acao: 'JUNTAR', setorId: unidade.id, nome: unidade.nome } : { acao: 'CRIAR' },
    })
  }
  for (const proposta of novos.values()) {
    if (proposta.sugestao.acao === 'JUNTAR') presentes.add(proposta.sugestao.setorId)
  }
  const ausentes = setores
    .filter((setor) => setor.ativo && !presentes.has(setor.id))
    .map((setor) => ({ setorId: setor.id, nome: setor.nome }))
  return { setoresNovos: [...novos.values()], setoresAusentes: ausentes }
}

// ---------- Os profissionais ----------

/**
 * Quem está na escala (seção 5): a mesma pessoa pelo registro, quando há, ou pelo nome; e o profissional que já
 * existe, pelo registro, quando os dois têm, ou pelo nome. Devolve as pessoas e a chave da pessoa de cada linha.
 */
function planejarPessoas(linhas: LinhaLida[], existentes: ProfissionalDoSistema[]) {
  const pessoas = new Map<string, PessoaPlanejada>()
  const daLinha = new Map<number, string>()
  const comRegistroPeloNome = new Map<string, string[]>()

  const juntar = (chave: string, linha: LinhaLida) => {
    const pessoa = pessoas.get(chave)
    if (pessoa) {
      if (linha.funcao) pessoa.funcao = linha.funcao
      if (!pessoa.registro && linha.registro) pessoa.registro = linha.registro
    } else {
      pessoas.set(chave, {
        chave,
        nome: linha.profissional,
        registro: linha.registro,
        funcao: linha.funcao,
        profissionalId: null,
      })
    }
    daLinha.set(linha.linha, chave)
  }

  // Primeiro quem tem registro; depois as linhas só com o nome, que vão para a pessoa de registro com o mesmo nome.
  for (const linha of linhas) {
    if (!linha.registro) continue
    const chave = `registro:${normalizarRegistro(linha.registro)}`
    if (!pessoas.has(chave)) {
      const nome = normalizar(linha.profissional)
      comRegistroPeloNome.set(nome, [...(comRegistroPeloNome.get(nome) ?? []), chave])
    }
    juntar(chave, linha)
  }
  for (const linha of linhas) {
    if (linha.registro) continue
    const nome = normalizar(linha.profissional)
    const comRegistro = comRegistroPeloNome.get(nome) ?? []
    juntar(comRegistro.length === 1 && comRegistro[0] ? comRegistro[0] : `nome:${nome}`, linha)
  }

  for (const pessoa of pessoas.values()) {
    const registro = pessoa.registro ? normalizarRegistro(pessoa.registro) : null
    const nome = normalizar(pessoa.nome)
    const peloRegistro = registro
      ? existentes.find(
          (existente) => existente.registro && normalizarRegistro(existente.registro) === registro,
        )
      : undefined
    const peloNome = existentes.find(
      (existente) => normalizar(existente.nome) === nome && (!registro || !existente.registro),
    )
    pessoa.profissionalId = (peloRegistro ?? peloNome)?.id ?? null
  }
  return { pessoas: [...pessoas.values()], daLinha }
}

// ---------- O plano ----------

/** As chaves das propostas, para a confirmação conferir que a prévia ainda é a do sistema de agora. */
export function assinaturaDasPropostas({ turnos, setoresNovos, setoresAusentes }: Propostas): string {
  return JSON.stringify({
    turnos: turnos.map((proposta) => [proposta.chave, proposta.planilha.inicio, proposta.planilha.fim]),
    setoresNovos: setoresNovos.map(({ chave, sugestao }) => [chave, sugestao]),
    setoresAusentes: setoresAusentes.map(({ setorId }) => setorId),
  })
}

/** O turno efetivo de cada plantão: os do sistema, com os horários ajustados, e os novos que vão ser criados. */
interface TurnoEfetivo {
  turno: TurnoDoPlantao
  horario: Horario
  nome: string
}

/**
 * Planeja a escala: as propostas, os plantões de cada linha com as escolhas (ou as sugestões), as pessoas, os
 * problemas e os avisos. A linha com problema fica de fora, e o resto entra. As linhas de setores fora do escopo
 * do Gestor ficam de fora com um aviso só.
 */
export function planejar(planilha: PlanilhaLida, contexto: Contexto, escolhas: Escolhas = {}): Plano {
  const problemas: Problema[] = []
  const comProblema = new Set<number>()
  const problema = (linha: number, mensagem: string) => {
    problemas.push({ linha, mensagem })
    comProblema.add(linha)
  }
  for (const linha of planilha.linhas) for (const mensagem of linha.problemas) problema(linha.linha, mensagem)

  // O escopo: o Gestor fica só com as linhas dos setores dele, e as outras saem com um aviso.
  const avisos: Aviso[] = []
  let foraDoEscopo = 0
  const linhas = planilha.linhas.filter(lidaInteira).filter((linha) => {
    if (contexto.setorIds === null && contexto.propoeSetores) return true
    const setor = setorPeloNome(linha.setor, contexto.setores)
    const dentro = setor !== undefined && (contexto.setorIds === null || contexto.setorIds.includes(setor.id))
    if (!dentro) foraDoEscopo += 1
    return dentro
  })
  if (foraDoEscopo > 0) {
    avisos.push({
      linha: null,
      mensagem:
        foraDoEscopo === 1
          ? '1 linha de um setor que não é seu ficou de fora.'
          : `${foraDoEscopo} linhas de setores que não são seus ficaram de fora.`,
    })
  }

  const turnos = proporTurnos(linhas, contexto)
  avisos.push(...turnos.avisos)
  const setores = contexto.propoeSetores
    ? proporSetores(linhas, planilha, contexto)
    : { setoresNovos: [], setoresAusentes: [] }
  const propostas: Propostas = { turnos: turnos.propostas, ...setores }

  // Os turnos com as escolhas: o ajuste muda o horário, e o turno novo entra na conta.
  const aplicar = (chave: string) => escolhas.turnos?.get(chave) ?? true
  const efetivos: TurnoEfetivo[] = contexto.turnos.map((turno) => {
    const ajuste = propostas.turnos.find(
      (proposta) => proposta.tipo === 'AJUSTAR' && proposta.turnoId === turno.id && aplicar(proposta.chave),
    )
    return { turno: { id: turno.id }, horario: ajuste?.planilha ?? horarioDoTurno(turno), nome: turno.nome }
  })
  const novosTurnos = new Map<string, TurnoEfetivo>()
  for (const proposta of propostas.turnos) {
    if (proposta.tipo !== 'CRIAR' || !aplicar(proposta.chave)) continue
    const efetivo = { turno: { chave: proposta.chave }, horario: proposta.planilha, nome: proposta.nome }
    efetivos.push(efetivo)
    novosTurnos.set(proposta.chave, efetivo)
  }

  const { pessoas, daLinha } = planejarPessoas(linhas, contexto.profissionais)
  const plantoes: PlantaoPlanejado[] = []
  const vistos = new Set<string>()

  for (const linha of linhas) {
    // O setor do plantão.
    let setor: SetorDoPlantao
    const existente = setorPeloNome(linha.setor, contexto.setores)
    if (existente) {
      setor = { id: existente.id }
    } else {
      const proposta = propostas.setoresNovos.find(({ chave }) => chave === normalizar(linha.setor))
      if (!proposta) continue // Fora do escopo: já contado no aviso.
      const destino: DestinoDoSetor = escolhas.setoresNovos?.get(proposta.chave) ?? proposta.sugestao
      if (destino.acao === 'DEIXAR_DE_FORA') {
        problema(linha.linha, `O setor ${proposta.nome} fica de fora.`)
        continue
      }
      setor = destino.acao === 'JUNTAR' ? { id: destino.setorId } : { chave: proposta.chave }
    }

    // Os turnos: os que o horário cobre por inteiro, se forem vários; senão, o do nome ou o do horário.
    const cobertos = efetivos.filter(({ horario }) => cobre(linha, horario))
    const peloNome = turnoPeloNome(linha.turno, contexto.turnos)
    let doPlantao: TurnoDoPlantao[]
    if (cobertos.length > 1) doPlantao = cobertos.map(({ turno }) => turno)
    else if (peloNome) doPlantao = [{ id: peloNome.id }]
    else if (cobertos.length === 1 && cobertos[0]) doPlantao = [cobertos[0].turno]
    else {
      const novo = novosTurnos.get(`novo-${normalizar(linha.turno)}`)
      if (novo) doPlantao = [novo.turno]
      else {
        problema(
          linha.linha,
          linha.turno
            ? `O turno ${linha.turno} não existe no sistema e não vai ser criado.`
            : `Sem o turno, e o horário (${textoDoHorario(linha)}) não cobre um turno inteiro.`,
        )
        continue
      }
    }

    const pessoa = daLinha.get(linha.linha) ?? ''
    for (const turno of doPlantao) {
      const chave = JSON.stringify([setor, turno, linha.diaDaSemana, linha.data, pessoa])
      if (vistos.has(chave)) continue
      vistos.add(chave)
      plantoes.push({
        linha: linha.linha,
        setor,
        turno,
        diaDaSemana: linha.diaDaSemana,
        data: linha.data,
        inicio: linha.inicio,
        fim: linha.fim,
        pessoa,
        funcao: linha.funcao,
      })
    }
  }

  // Só as pessoas com algum plantão: as das linhas que ficaram de fora não entram.
  const comPlantao = new Set(plantoes.map(({ pessoa }) => pessoa))
  return {
    propostas,
    plantoes,
    pessoas: pessoas.filter(({ chave }) => comPlantao.has(chave)),
    problemas: problemas.sort((a, b) => a.linha - b.linha),
    avisos,
    linhasComProblema: comProblema.size,
  }
}
