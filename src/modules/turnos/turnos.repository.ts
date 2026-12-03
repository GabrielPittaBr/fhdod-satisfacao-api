import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { prisma } from '../../database/prisma'
import type { Prisma } from '../../generated/prisma/client'
import type { DadosDoTurno, Turno } from './turnos.schemas'

// Linhas da auditoria: a criação e a edição de um turno, que não é de um setor.
const ENTIDADE = 'turnos'

/** Os campos do `Turno` do contrato. */
const CAMPOS = {
  id: true,
  nome: true,
  horaInicio: true,
  horaFim: true,
  ordem: true,
} satisfies Prisma.TurnoSelect

/** O nome e os horários, como vão para a auditoria. */
function editaveis({ nome, horaInicio, horaFim }: DadosDoTurno): DadosDoTurno {
  return { nome, horaInicio, horaFim }
}

function mesmoTurno(a: DadosDoTurno, b: DadosDoTurno): boolean {
  return a.nome === b.nome && a.horaInicio === b.horaInicio && a.horaFim === b.horaFim
}

export const turnosRepository = {
  /** Todos os turnos, na ordem definida; no empate, o mais antigo primeiro. */
  listar(): Promise<Turno[]> {
    return prisma.turno.findMany({ select: CAMPOS, orderBy: [{ ordem: 'asc' }, { id: 'asc' }] })
  },

  /** Cria o turno no fim da ordem e registra na auditoria. */
  criar(dados: DadosDoTurno, autor: Autor): Promise<Turno> {
    return prisma.$transaction(async (tx) => {
      const { _max } = await tx.turno.aggregate({ _max: { ordem: true } })
      const turno = await tx.turno.create({
        data: { ...editaveis(dados), ordem: (_max.ordem ?? 0) + 1 },
        select: CAMPOS,
      })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'criacao_de_turno',
          entidade: ENTIDADE,
          entidadeId: turno.id,
          setores: [],
          dados: { ...editaveis(dados) },
        }),
      })
      return turno
    })
  },

  /**
   * Troca o nome e os horários e registra o antes e o depois na auditoria. Devolve `null` se o turno não existir;
   * se nada mudar, devolve o turno como está, sem gravar.
   */
  editar(id: number, dados: DadosDoTurno, autor: Autor): Promise<Turno | null> {
    return prisma.$transaction(async (tx) => {
      const atual = await tx.turno.findUnique({ where: { id }, select: CAMPOS })
      if (!atual) return null
      if (mesmoTurno(atual, dados)) return atual

      const turno = await tx.turno.update({ where: { id }, data: editaveis(dados), select: CAMPOS })
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'edicao_de_turno',
          entidade: ENTIDADE,
          entidadeId: id,
          setores: [],
          dados: { antes: { ...editaveis(atual) }, depois: { ...editaveis(turno) } },
        }),
      })
      return turno
    })
  },
}
