import { autorDe } from '../../database/auditoria'
import { traduzirErroDoPrisma } from '../../database/erros'
import { AppError } from '../../shared/errors/app-error'
import type { UsuarioAutenticado } from '../../shared/security/acesso'
import { turnosRepository } from './turnos.repository'
import { MENSAGEM_TURNO_NAO_ENCONTRADO, type DadosDoTurno, type Turno } from './turnos.schemas'

// Quem chama a criação e a edição já passou pelo `authorize('turnos:gerenciar')`: só o Super Admin. O `usuario`
// é quem está logado, o autor da linha da auditoria.

export const turnosService = {
  /** Todos os turnos, na ordem. Qualquer perfil lê a lista inteira. */
  listar(): Promise<Turno[]> {
    return turnosRepository.listar()
  },

  /** Cria o turno no fim da ordem e registra na auditoria. */
  criar(usuario: UsuarioAutenticado, dados: DadosDoTurno, ip: string | null): Promise<Turno> {
    return turnosRepository.criar(dados, autorDe(usuario, ip))
  },

  /**
   * Troca o nome e os horários; a ordem não muda. O antes e o depois vão para a auditoria. Turnos não são
   * desativados nem apagados: as respostas guardam o turno em que o paciente foi atendido. Turno inexistente
   * dá 404. A edição que não muda nada responde com o turno, sem gravar.
   */
  async editar(
    usuario: UsuarioAutenticado,
    id: number,
    dados: DadosDoTurno,
    ip: string | null,
  ): Promise<Turno> {
    let turno: Turno | null
    try {
      turno = await turnosRepository.editar(id, dados, autorDe(usuario, ip))
    } catch (erro) {
      throw traduzirErroDoPrisma(erro, {
        naoEncontrado: AppError.naoEncontrado(MENSAGEM_TURNO_NAO_ENCONTRADO),
      })
    }
    if (!turno) throw AppError.naoEncontrado(MENSAGEM_TURNO_NAO_ENCONTRADO)
    return turno
  },
}
