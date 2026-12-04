import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { prisma } from '../../database/prisma'
import { refazerVinculos } from '../../database/vinculos'
import type { Prisma } from '../../generated/prisma/client'
import { paginar, type Paginacao } from '../../shared/http/pagination'
import { somarDias } from '../../shared/rules/calendario'
import type { TipoDaEscala } from './escalas.leitura'
import type {
  Contexto,
  PessoaPlanejada,
  PlantaoPlanejado,
  PropostaDeSetor,
  PropostaDeTurno,
} from './escalas.planejamento'
import { slugDoNome } from './escalas.texto'

// Linhas da auditoria: a importação e a confirmação de uma escala, com os setores dela. As mudanças nos turnos e
// nos setores que a confirmação aplica gravam as ações dos cadastros, como as rotas deles.
const ENTIDADE = 'escalas'

/** A confirmação grava a escala de um hospital inteiro e refaz os vínculos de meses de avaliações. */
const TEMPO_DA_CONFIRMACAO = { maxWait: 10_000, timeout: 120_000 }

/** `AAAA-MM-DD` como a data de uma coluna `date`: a meia-noite em UTC, que o Prisma grava como o próprio dia. */
function dataDoBanco(data: string): Date {
  return new Date(`${data}T00:00:00Z`)
}

function dataDoDia(data: Date | null): string | null {
  return data ? data.toISOString().slice(0, 10) : null
}

/** O rascunho, como a confirmação o lê. */
export interface RascunhoGravado {
  id: number
  tipo: TipoDaEscala
  status: 'RASCUNHO' | 'CONFIRMADA'
  importadoPorId: number
  arquivoNome: string
  previa: Prisma.JsonValue
}

/** O que a confirmação grava, já decidido pelo service. */
export interface Confirmacao {
  escalaId: number
  arquivoNome: string
  tipo: TipoDaEscala
  vigenteDesde: string
  vigenteAte: string | null
  ajustarTurnos: Extract<PropostaDeTurno, { tipo: 'AJUSTAR' }>[]
  criarTurnos: Extract<PropostaDeTurno, { tipo: 'CRIAR' }>[]
  criarSetores: PropostaDeSetor[]
  desativarSetores: number[]
  pessoas: PessoaPlanejada[]
  plantoes: PlantaoPlanejado[]
  linhasDeFora: number
  /** A prévia gravada, com as escolhas, para o histórico. */
  previa: Prisma.InputJsonObject
}

export interface Confirmada {
  confirmadoEm: Date
  setorIds: number[]
  avaliacoesVinculadas: number
}

/** Uma linha da lista, antes de virar o `Escala` do contrato. */
export interface EscalaDaLista {
  id: number
  tipo: TipoDaEscala
  status: 'RASCUNHO' | 'CONFIRMADA'
  vigenteDesde: string | null
  vigenteAte: string | null
  arquivoNome: string
  previa: Prisma.JsonValue
  importadoPor: { id: number; nome: string }
  importadoEm: Date
  confirmadoEm: Date | null
  /** Os plantões por setor, só nas confirmadas. */
  setores: { id: number; nome: string; plantoes: number }[]
}

/** Um endereço que ainda não é de nenhum setor: `uti-adulto`, `uti-adulto-2`... */
async function slugLivre(tx: Prisma.TransactionClient, nome: string): Promise<string> {
  const base = slugDoNome(nome).slice(0, 90).replace(/-+$/, '')
  const usados = new Set(
    (await tx.setor.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } })).map(
      ({ slug }) => slug,
    ),
  )
  let slug = base
  for (let numero = 2; usados.has(slug); numero += 1) slug = `${base}-${numero}`
  return slug
}

export const escalasRepository = {
  /** Os turnos, os setores e os profissionais de agora, para planejar a escala. */
  async sistema(): Promise<Pick<Contexto, 'turnos' | 'setores' | 'profissionais'>> {
    const [turnos, setores, profissionais] = await Promise.all([
      prisma.turno.findMany({
        select: { id: true, nome: true, horaInicio: true, horaFim: true },
        orderBy: [{ ordem: 'asc' }, { id: 'asc' }],
      }),
      prisma.setor.findMany({
        select: { id: true, nome: true, slug: true, ativo: true },
        orderBy: { id: 'asc' },
      }),
      prisma.profissional.findMany({
        select: { id: true, nome: true, registro: true },
        orderBy: { id: 'asc' },
      }),
    ])
    return { turnos, setores, profissionais }
  },

  /** Grava o rascunho com a prévia e registra a importação na auditoria. */
  criarRascunho(
    rascunho: {
      tipo: TipoDaEscala
      arquivoNome: string
      vigenteDesde: string | null
      vigenteAte: string | null
      previa: Prisma.InputJsonObject
    },
    autor: Autor,
    auditoria: { setores: number[]; dados: Prisma.InputJsonObject },
  ): Promise<{ id: number; importadoEm: Date }> {
    return prisma.$transaction(async (tx) => {
      const escala = await tx.escala.create({
        data: {
          tipo: rascunho.tipo,
          arquivoNome: rascunho.arquivoNome,
          vigenteDesde: rascunho.vigenteDesde ? dataDoBanco(rascunho.vigenteDesde) : null,
          vigenteAte: rascunho.vigenteAte ? dataDoBanco(rascunho.vigenteAte) : null,
          previa: rascunho.previa,
          importadoPorId: autor.usuarioId,
        },
        select: { id: true, importadoEm: true },
      })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'importacao_de_escala',
          entidade: ENTIDADE,
          entidadeId: escala.id,
          setores: auditoria.setores,
          dados: auditoria.dados,
        }),
      })
      return escala
    })
  },

  /** O rascunho pelo ID, ou `null`. */
  buscar(id: number): Promise<RascunhoGravado | null> {
    return prisma.escala.findUnique({
      where: { id },
      select: { id: true, tipo: true, status: true, importadoPorId: true, arquivoNome: true, previa: true },
    })
  },

  /**
   * Confirma o rascunho numa transação só: os turnos ajustados e criados, os setores criados (desativados) e
   * desativados, os profissionais, os plantões e os vínculos das avaliações dos dias da escala, cada mudança nos
   * cadastros com a linha dela na auditoria. Devolve `null` se o rascunho já tiver sido confirmado.
   */
  confirmar(confirmacao: Confirmacao, autor: Autor): Promise<Confirmada | null> {
    return prisma.$transaction(async (tx) => {
      // A troca da situação é a trava: das duas confirmações do mesmo rascunho, só uma passa.
      const confirmadoEm = new Date()
      const { count } = await tx.escala.updateMany({
        where: { id: confirmacao.escalaId, status: 'RASCUNHO' },
        data: {
          status: 'CONFIRMADA',
          vigenteDesde: dataDoBanco(confirmacao.vigenteDesde),
          vigenteAte: confirmacao.vigenteAte ? dataDoBanco(confirmacao.vigenteAte) : null,
          confirmadoEm,
          previa: confirmacao.previa,
        },
      })
      if (count === 0) return null

      for (const ajuste of confirmacao.ajustarTurnos) {
        const antes = await tx.turno.findUniqueOrThrow({
          where: { id: ajuste.turnoId },
          select: { nome: true, horaInicio: true, horaFim: true },
        })
        const depois = { nome: antes.nome, horaInicio: ajuste.planilha.inicio, horaFim: ajuste.planilha.fim }
        await tx.turno.update({ where: { id: ajuste.turnoId }, data: depois })
        await tx.auditoria.create({
          data: linhaDeAuditoria(autor, {
            acao: 'edicao_de_turno',
            entidade: 'turnos',
            entidadeId: ajuste.turnoId,
            setores: [],
            dados: { antes, depois },
          }),
        })
      }

      const turnosCriados = new Map<string, number>()
      for (const novo of confirmacao.criarTurnos) {
        const { _max } = await tx.turno.aggregate({ _max: { ordem: true } })
        const dados = { nome: novo.nome, horaInicio: novo.planilha.inicio, horaFim: novo.planilha.fim }
        const turno = await tx.turno.create({
          data: { ...dados, ordem: (_max.ordem ?? 0) + 1 },
          select: { id: true },
        })
        turnosCriados.set(novo.chave, turno.id)
        await tx.auditoria.create({
          data: linhaDeAuditoria(autor, {
            acao: 'criacao_de_turno',
            entidade: 'turnos',
            entidadeId: turno.id,
            setores: [],
            dados,
          }),
        })
      }

      const setoresCriados = new Map<string, number>()
      for (const novo of confirmacao.criarSetores) {
        const dados = { nome: novo.nome, slug: await slugLivre(tx, novo.nome), descricao: novo.descricao }
        // O setor nasce desativado: entra na pesquisa quando o Super Admin cadastrar as perguntas e ativá-lo.
        const setor = await tx.setor.create({ data: { ...dados, ativo: false }, select: { id: true } })
        setoresCriados.set(novo.chave, setor.id)
        await tx.auditoria.create({
          data: linhaDeAuditoria(autor, {
            acao: 'criacao_de_setor',
            entidade: 'setores',
            entidadeId: setor.id,
            setores: [setor.id],
            dados: { ...dados, ativo: false },
          }),
        })
      }

      for (const setorId of confirmacao.desativarSetores) {
        const desativado = await tx.setor.updateMany({
          where: { id: setorId, ativo: true },
          data: { ativo: false },
        })
        if (desativado.count === 0) continue
        await tx.auditoria.create({
          data: linhaDeAuditoria(autor, {
            acao: 'alteracao_de_status_de_setor',
            entidade: 'setores',
            entidadeId: setorId,
            setores: [setorId],
            dados: { ativo: false },
          }),
        })
      }

      // Os profissionais: os novos são criados; os que já existem ganham o registro que faltava e a função de agora.
      const profissionais = new Map<string, number>()
      for (const pessoa of confirmacao.pessoas) {
        if (pessoa.profissionalId === null) {
          const criado = await tx.profissional.create({
            data: { nome: pessoa.nome, funcao: pessoa.funcao, registro: pessoa.registro },
            select: { id: true },
          })
          profissionais.set(pessoa.chave, criado.id)
          continue
        }
        profissionais.set(pessoa.chave, pessoa.profissionalId)
        const atual = await tx.profissional.findUniqueOrThrow({
          where: { id: pessoa.profissionalId },
          select: { registro: true, funcao: true },
        })
        const muda = {
          ...(!atual.registro && pessoa.registro && { registro: pessoa.registro }),
          ...(pessoa.funcao && pessoa.funcao !== atual.funcao && { funcao: pessoa.funcao }),
        }
        if (Object.keys(muda).length > 0) {
          await tx.profissional.update({ where: { id: pessoa.profissionalId }, data: muda })
        }
      }

      const idDoSetor = (setor: PlantaoPlanejado['setor']) =>
        'id' in setor ? setor.id : (setoresCriados.get(setor.chave) ?? 0)
      const idDoTurno = (turno: PlantaoPlanejado['turno']) =>
        'id' in turno ? turno.id : (turnosCriados.get(turno.chave) ?? 0)
      await tx.plantao.createMany({
        data: confirmacao.plantoes.map((plantao) => ({
          escalaId: confirmacao.escalaId,
          setorId: idDoSetor(plantao.setor),
          turnoId: idDoTurno(plantao.turno),
          profissionalId: profissionais.get(plantao.pessoa) ?? 0,
          diaDaSemana: plantao.diaDaSemana,
          data: plantao.data ? dataDoBanco(plantao.data) : null,
          inicio: plantao.inicio,
          fim: plantao.fim,
          funcao: plantao.funcao,
        })),
      })

      const setorIds = [...new Set(confirmacao.plantoes.map(({ setor }) => idDoSetor(setor)))].sort(
        (a, b) => a - b,
      )
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'confirmacao_de_escala',
          entidade: ENTIDADE,
          entidadeId: confirmacao.escalaId,
          setores: setorIds,
          dados: {
            arquivoNome: confirmacao.arquivoNome,
            tipo: confirmacao.tipo,
            vigenteDesde: confirmacao.vigenteDesde,
            vigenteAte: confirmacao.vigenteAte,
            plantoes: confirmacao.plantoes.length,
            linhasDeFora: confirmacao.linhasDeFora,
          },
        }),
      })

      // As avaliações dos dias da escala. A da noite do dia seguinte ao último também, porque pega a madrugada.
      const avaliacoesVinculadas = await refazerVinculos(tx, {
        setorIds,
        desde: confirmacao.vigenteDesde,
        ate: confirmacao.vigenteAte ? somarDias(confirmacao.vigenteAte, 1) : null,
      })
      return { confirmadoEm, setorIds, avaliacoesVinculadas }
    }, TEMPO_DA_CONFIRMACAO)
  },

  /**
   * As escalas da lista, da importação mais recente para a mais antiga: as confirmadas com algum setor do escopo
   * (todas, com `setorIds` nulo) e os rascunhos de quem pede. Os setores de cada confirmada vêm só os do escopo.
   * Com `id`, só essa escala, se ela estiver na lista.
   */
  async listar(
    usuarioId: number,
    setorIds: readonly number[] | null,
    paginacao: Paginacao,
    id?: number,
  ): Promise<{ escalas: EscalaDaLista[]; total: number }> {
    const doEscopo = setorIds === null ? {} : { setorId: { in: [...setorIds] } }
    const where: Prisma.EscalaWhereInput = {
      ...(id !== undefined && { id }),
      OR: [
        { status: 'CONFIRMADA', ...(setorIds !== null && { plantoes: { some: doEscopo } }) },
        { status: 'RASCUNHO', importadoPorId: usuarioId },
      ],
    }
    const { skip, take } = paginar(paginacao)
    const [linhas, total] = await prisma.$transaction([
      prisma.escala.findMany({
        where,
        select: {
          id: true,
          tipo: true,
          status: true,
          vigenteDesde: true,
          vigenteAte: true,
          arquivoNome: true,
          previa: true,
          importadoEm: true,
          confirmadoEm: true,
          importadoPor: { select: { id: true, nome: true } },
        },
        orderBy: [{ importadoEm: 'desc' }, { id: 'desc' }],
        skip,
        take,
      }),
      prisma.escala.count({ where }),
    ])

    const confirmadas = linhas.filter(({ status }) => status === 'CONFIRMADA').map(({ id }) => id)
    const porSetor =
      confirmadas.length === 0
        ? []
        : await prisma.plantao.groupBy({
            by: ['escalaId', 'setorId'],
            where: { escalaId: { in: confirmadas }, ...doEscopo },
            _count: { _all: true },
          })
    const nomes = new Map(
      (
        await prisma.setor.findMany({
          where: { id: { in: [...new Set(porSetor.map(({ setorId }) => setorId))] } },
          select: { id: true, nome: true },
        })
      ).map(({ id, nome }) => [id, nome]),
    )

    return {
      escalas: linhas.map((linha) => ({
        ...linha,
        vigenteDesde: dataDoDia(linha.vigenteDesde),
        vigenteAte: dataDoDia(linha.vigenteAte),
        setores: porSetor
          .filter(({ escalaId }) => escalaId === linha.id)
          .map(({ setorId, _count }) => ({
            id: setorId,
            nome: nomes.get(setorId) ?? '',
            plantoes: _count._all,
          })),
      })),
      total,
    }
  },
}
