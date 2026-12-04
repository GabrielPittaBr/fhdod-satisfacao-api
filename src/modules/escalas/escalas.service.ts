import { autorDe } from '../../database/auditoria'
import type { Prisma } from '../../generated/prisma/client'
import { AppError } from '../../shared/errors/app-error'
import type { Meta, Paginacao } from '../../shared/http/pagination'
import { hojeEmBrasilia } from '../../shared/rules/calendario'
import { temPermissao, type UsuarioAutenticado } from '../../shared/security/acesso'
import { erroDoArquivo, lerPlanilha, type PlanilhaLida } from './escalas.leitura'
import {
  assinaturaDasPropostas,
  planejar,
  type Contexto,
  type DestinoDoSetor,
  type Escolhas,
  type Plano,
  type Propostas,
  type SetorDoPlantao,
  type TurnoDoPlantao,
} from './escalas.planejamento'
import { escalasRepository, type EscalaDaLista } from './escalas.repository'
import {
  MENSAGEM_ESCALA_JA_CONFIRMADA,
  MENSAGEM_ESCALA_NAO_ENCONTRADA,
  MENSAGEM_NADA_PARA_GRAVAR,
  MENSAGEM_PREVIA_DESATUALIZADA,
  MENSAGEM_SEM_ARQUIVO,
  MENSAGENS_DA_CONFIRMACAO,
  type DadosDaConfirmacao,
  type Escala,
  type EscalaConfirmada,
  type PreviaDaEscala,
} from './escalas.schemas'

// A importação das escalas (docs/escalas.md, seção 8): o envio lê a planilha e grava um rascunho com a prévia; a
// confirmação refaz a conta com as escolhas, sobre o sistema de agora, e grava tudo numa transação só. Quem chama
// já passou pelo `authorize('escalas:gerenciar')`: o Super Admin e o Gestor.

/** A prévia sem o que só existe depois de gravada. */
type PreviaMontada = Omit<PreviaDaEscala, 'id' | 'arquivoNome' | 'importadoEm'>

/** O que o rascunho guarda em `previa`: as linhas lidas, a prévia mostrada e as chaves das propostas. */
interface PreviaGravada {
  planilha: PlanilhaLida
  previa: PreviaMontada
  assinatura: string
}

const colacao = new Intl.Collator('pt-BR')

function contextoDe(
  usuario: UsuarioAutenticado,
  sistema: Pick<Contexto, 'turnos' | 'setores' | 'profissionais'>,
): Contexto {
  return {
    ...sistema,
    setorIds: usuario.setorIds,
    propoeTurnos: temPermissao(usuario, 'turnos:gerenciar'),
    propoeSetores: temPermissao(usuario, 'setores:gerenciar'),
  }
}

/** O primeiro e o último dia dos plantões da escala com datas. */
function periodoDasDatas(plano: Plano): { vigenteDesde: string | null; vigenteAte: string | null } {
  const datas = plano.plantoes.flatMap(({ data }) => (data ? [data] : [])).sort()
  return { vigenteDesde: datas[0] ?? null, vigenteAte: datas.at(-1) ?? null }
}

/** A prévia do contrato: o resumo por setor e turno, as propostas, os profissionais, os problemas e os avisos. */
function montarPrevia(planilha: PlanilhaLida, plano: Plano, contexto: Contexto): PreviaMontada {
  const { propostas } = plano
  const nomeDoSetor = (setor: SetorDoPlantao) =>
    'id' in setor
      ? (contexto.setores.find(({ id }) => id === setor.id)?.nome ?? '')
      : (propostas.setoresNovos.find(({ chave }) => chave === setor.chave)?.nome ?? '')
  const novos = propostas.turnos.filter(({ tipo }) => tipo === 'CRIAR')
  const posicaoDoTurno = (turno: TurnoDoPlantao) =>
    'id' in turno
      ? contexto.turnos.findIndex(({ id }) => id === turno.id)
      : contexto.turnos.length + novos.findIndex(({ chave }) => chave === turno.chave)
  const nomeDoTurno = (turno: TurnoDoPlantao) =>
    'id' in turno
      ? (contexto.turnos.find(({ id }) => id === turno.id)?.nome ?? '')
      : (novos.find(({ chave }) => chave === turno.chave)?.nome ?? '')

  type TurnoDoResumo = PreviaMontada['resumo']['setores'][number]['turnos'][number] & { posicao: number }
  const setores = new Map<
    string,
    { id: number | null; nome: string; plantoes: number; turnos: Map<string, TurnoDoResumo> }
  >()
  for (const { setor, turno } of plano.plantoes) {
    const chave = JSON.stringify(setor)
    let doSetor = setores.get(chave)
    if (!doSetor) {
      doSetor = {
        id: 'id' in setor ? setor.id : null,
        nome: nomeDoSetor(setor),
        plantoes: 0,
        turnos: new Map(),
      }
      setores.set(chave, doSetor)
    }
    doSetor.plantoes += 1
    const chaveDoTurno = JSON.stringify(turno)
    const doTurno = doSetor.turnos.get(chaveDoTurno)
    if (doTurno) doTurno.plantoes += 1
    else {
      doSetor.turnos.set(chaveDoTurno, {
        id: 'id' in turno ? turno.id : null,
        nome: nomeDoTurno(turno),
        plantoes: 1,
        posicao: posicaoDoTurno(turno),
      })
    }
  }

  const pessoa = ({
    nome,
    funcao,
    registro,
  }: {
    nome: string
    funcao: string | null
    registro: string | null
  }) => ({
    nome,
    funcao,
    registro,
  })
  const existentes = new Map<number, PreviaMontada['profissionais']['existentes'][number]>()
  for (const { profissionalId, ...dados } of plano.pessoas) {
    if (profissionalId !== null && !existentes.has(profissionalId)) {
      existentes.set(profissionalId, { id: profissionalId, ...pessoa(dados) })
    }
  }
  const porNome = (a: { nome: string }, b: { nome: string }) => colacao.compare(a.nome, b.nome)

  return {
    tipo: planilha.tipo,
    periodo: planilha.tipo === 'DATAS' ? periodoDasDatas(plano) : { vigenteDesde: null, vigenteAte: null },
    resumo: {
      linhas: planilha.linhas.length,
      linhasComProblema: plano.linhasComProblema,
      plantoes: plano.plantoes.length,
      profissionaisNovos: plano.pessoas.filter(({ profissionalId }) => profissionalId === null).length,
      profissionaisExistentes: existentes.size,
      setores: [...setores.values()]
        .map(({ turnos, ...setor }) => ({
          ...setor,
          turnos: [...turnos.values()]
            .sort((a, b) => a.posicao - b.posicao)
            .map(({ posicao: _posicao, ...turno }) => turno),
        }))
        .sort(porNome),
    },
    propostas: {
      turnos: propostas.turnos.map((proposta) =>
        proposta.tipo === 'AJUSTAR' ? proposta : { ...proposta, turnoId: null, sistema: null },
      ),
      setoresNovos: propostas.setoresNovos.map(({ sugestao, ...proposta }) => ({
        ...proposta,
        sugestao:
          sugestao.acao === 'JUNTAR' ? sugestao : { acao: 'CRIAR' as const, setorId: null, nome: null },
      })),
      setoresAusentes: propostas.setoresAusentes,
    },
    profissionais: {
      novos: plano.pessoas
        .filter(({ profissionalId }) => profissionalId === null)
        .map((dados) => ({ id: null, ...pessoa(dados) }))
        .sort(porNome),
      existentes: [...existentes.values()].sort(porNome),
    },
    problemas: plano.problemas,
    avisos: plano.avisos,
  }
}

/** Confere as escolhas contra as propostas da prévia e as transforma no que o planejamento usa. */
function escolhasDa(dados: DadosDaConfirmacao, propostas: Propostas, contexto: Contexto): Escolhas {
  const erro = (campo: string, mensagem: string) => AppError.validacao([{ campo, mensagem }])

  const turnos = new Map<string, boolean>()
  dados.turnos.forEach(({ chave, aplicar }, posicao) => {
    if (!propostas.turnos.some((proposta) => proposta.chave === chave)) {
      throw erro(`turnos.${posicao}.chave`, MENSAGENS_DA_CONFIRMACAO.chaveDesconhecida)
    }
    turnos.set(chave, aplicar)
  })

  const desativar = new Set<number>()
  dados.desativarSetores.forEach((setorId, posicao) => {
    if (!propostas.setoresAusentes.some((ausente) => ausente.setorId === setorId)) {
      throw erro(`desativarSetores.${posicao}`, MENSAGENS_DA_CONFIRMACAO.desativarForaDaPrevia)
    }
    desativar.add(setorId)
  })

  const setoresNovos = new Map<string, DestinoDoSetor>()
  dados.setoresNovos.forEach(({ chave, acao, setorId }, posicao) => {
    if (!propostas.setoresNovos.some((proposta) => proposta.chave === chave)) {
      throw erro(`setoresNovos.${posicao}.chave`, MENSAGENS_DA_CONFIRMACAO.chaveDesconhecida)
    }
    if (acao !== 'JUNTAR') {
      setoresNovos.set(chave, { acao })
      return
    }
    const destino = contexto.setores.find(({ id }) => id === setorId)
    if (!destino) throw erro(`setoresNovos.${posicao}.setorId`, MENSAGENS_DA_CONFIRMACAO.setorInexistente)
    setoresNovos.set(chave, { acao, setorId: destino.id })
  })

  // A sugestão de juntar também conta: não dá para juntar linhas a um setor que vai ser desativado.
  for (const proposta of propostas.setoresNovos) {
    const destino = setoresNovos.get(proposta.chave) ?? proposta.sugestao
    if (destino.acao === 'JUNTAR' && desativar.has(destino.setorId)) {
      throw erro('desativarSetores', MENSAGENS_DA_CONFIRMACAO.juntarADesativado)
    }
  }
  return { turnos, setoresNovos, desativarSetores: desativar }
}

/** A escala da lista no formato do contrato: o rascunho tira os setores e os plantões da prévia. */
function escalaDe(linha: EscalaDaLista): Escala {
  const previa = (linha.previa as unknown as PreviaGravada | null)?.previa
  const confirmada = linha.status === 'CONFIRMADA'
  return {
    id: linha.id,
    tipo: linha.tipo,
    status: linha.status,
    vigenteDesde: linha.vigenteDesde,
    vigenteAte: linha.vigenteAte,
    arquivoNome: linha.arquivoNome,
    setores: confirmada
      ? [...linha.setores]
          .sort((a, b) => colacao.compare(a.nome, b.nome))
          .map(({ id, nome }) => ({ id, nome }))
      : (previa?.resumo.setores ?? []).map(({ id, nome }) => ({ id, nome })),
    plantoes: confirmada
      ? linha.setores.reduce((total, { plantoes }) => total + plantoes, 0)
      : (previa?.resumo.plantoes ?? 0),
    importadoPor: linha.importadoPor,
    importadoEm: linha.importadoEm.toISOString(),
    confirmadoEm: linha.confirmadoEm?.toISOString() ?? null,
  }
}

export const escalasService = {
  /** As escalas confirmadas nos setores de quem pede e os rascunhos dele, da importação mais recente para a mais antiga. */
  async listar(
    usuario: UsuarioAutenticado,
    paginacao: Paginacao,
  ): Promise<{ escalas: Escala[]; meta: Meta }> {
    const { escalas, total } = await escalasRepository.listar(usuario.id, usuario.setorIds, paginacao)
    return { escalas: escalas.map(escalaDe), meta: { ...paginacao, total } }
  },

  /**
   * Lê a planilha e grava o rascunho com a prévia: nada muda nos turnos, nos setores nem nas avaliações. A importação
   * vai para a auditoria, com os setores que já existem na escala.
   */
  async importar(
    usuario: UsuarioAutenticado,
    arquivo: unknown,
    arquivoNome: string,
    ip: string | null,
  ): Promise<PreviaDaEscala> {
    if (!Buffer.isBuffer(arquivo) || arquivo.length === 0) throw erroDoArquivo(MENSAGEM_SEM_ARQUIVO)
    const planilha = await lerPlanilha(arquivo)
    const contexto = contextoDe(usuario, await escalasRepository.sistema())
    const plano = planejar(planilha, contexto)
    const previa = montarPrevia(planilha, plano, contexto)
    const gravada: PreviaGravada = { planilha, previa, assinatura: assinaturaDasPropostas(plano.propostas) }

    const setores = [
      ...new Set(plano.plantoes.flatMap(({ setor }) => ('id' in setor ? [setor.id] : []))),
    ].sort((a, b) => a - b)
    const { id, importadoEm } = await escalasRepository.criarRascunho(
      {
        tipo: planilha.tipo,
        arquivoNome,
        ...previa.periodo,
        previa: gravada as unknown as Prisma.InputJsonObject,
      },
      autorDe(usuario, ip),
      {
        setores,
        dados: {
          arquivoNome,
          tipo: planilha.tipo,
          ...previa.periodo,
          linhas: previa.resumo.linhas,
          linhasComProblema: previa.resumo.linhasComProblema,
          plantoes: previa.resumo.plantoes,
        },
      },
    )
    return { id, arquivoNome, importadoEm: importadoEm.toISOString(), ...previa }
  },

  /**
   * Confirma o rascunho de quem pede, com as escolhas. 404 para o rascunho que não existe ou que é de outra pessoa;
   * 409 para o já confirmado e para a prévia desatualizada (os turnos ou os setores mudaram depois dela); 400 para
   * uma escolha que não está na prévia e para a escala sem nenhuma linha para gravar.
   */
  async confirmar(
    usuario: UsuarioAutenticado,
    id: number,
    dados: DadosDaConfirmacao,
    ip: string | null,
  ): Promise<EscalaConfirmada> {
    const rascunho = await escalasRepository.buscar(id)
    if (!rascunho || rascunho.importadoPorId !== usuario.id) {
      throw AppError.naoEncontrado(MENSAGEM_ESCALA_NAO_ENCONTRADA)
    }
    if (rascunho.status === 'CONFIRMADA') throw AppError.conflito(MENSAGEM_ESCALA_JA_CONFIRMADA)

    const gravada = rascunho.previa as unknown as PreviaGravada
    const contexto = contextoDe(usuario, await escalasRepository.sistema())
    const padrao = planejar(gravada.planilha, contexto)
    if (assinaturaDasPropostas(padrao.propostas) !== gravada.assinatura) {
      throw AppError.conflito(MENSAGEM_PREVIA_DESATUALIZADA)
    }
    const escolhas = escolhasDa(dados, padrao.propostas, contexto)
    const plano = planejar(gravada.planilha, contexto, escolhas)
    if (plano.plantoes.length === 0) throw AppError.validacao([], MENSAGEM_NADA_PARA_GRAVAR)

    let vigencia: { vigenteDesde: string; vigenteAte: string | null }
    if (rascunho.tipo === 'DATAS') {
      if (dados.vigenteDesde !== undefined) {
        const mensagem = MENSAGENS_DA_CONFIRMACAO.vigenteDesdeNaEscalaComDatas
        throw AppError.validacao([{ campo: 'vigenteDesde', mensagem }], mensagem)
      }
      const { vigenteDesde, vigenteAte } = periodoDasDatas(plano)
      vigencia = { vigenteDesde: vigenteDesde ?? hojeEmBrasilia(), vigenteAte }
    } else {
      vigencia = { vigenteDesde: dados.vigenteDesde ?? hojeEmBrasilia(), vigenteAte: null }
    }

    const aplicar = (chave: string) => escolhas.turnos?.get(chave) ?? true
    const destino = (chave: string, sugestao: DestinoDoSetor) => escolhas.setoresNovos?.get(chave) ?? sugestao
    const confirmada = await escalasRepository.confirmar(
      {
        escalaId: id,
        arquivoNome: rascunho.arquivoNome,
        tipo: rascunho.tipo,
        ...vigencia,
        ajustarTurnos: plano.propostas.turnos.flatMap((proposta) =>
          proposta.tipo === 'AJUSTAR' && aplicar(proposta.chave) ? [proposta] : [],
        ),
        criarTurnos: plano.propostas.turnos.flatMap((proposta) =>
          proposta.tipo === 'CRIAR' && aplicar(proposta.chave) ? [proposta] : [],
        ),
        criarSetores: plano.propostas.setoresNovos.filter(
          ({ chave, sugestao }) => destino(chave, sugestao).acao === 'CRIAR',
        ),
        desativarSetores: [...(escolhas.desativarSetores ?? [])],
        pessoas: plano.pessoas,
        plantoes: plano.plantoes,
        linhasDeFora: plano.linhasComProblema,
        previa: { ...gravada, escolhas: dados } as unknown as Prisma.InputJsonObject,
      },
      autorDe(usuario, ip),
    )
    if (!confirmada) throw AppError.conflito(MENSAGEM_ESCALA_JA_CONFIRMADA)

    const { escalas } = await escalasRepository.listar(
      usuario.id,
      usuario.setorIds,
      { pagina: 1, porPagina: 1 },
      id,
    )
    const [escala] = escalas
    if (!escala) throw new Error(`Escala ${id} confirmada e fora da lista`)
    return {
      ...escalaDe(escala),
      linhasDeFora: plano.linhasComProblema,
      avaliacoesVinculadas: confirmada.avaliacoesVinculadas,
    }
  },
}
