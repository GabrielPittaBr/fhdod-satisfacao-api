import { autorDe } from '../../database/auditoria'
import type { UsuarioAutenticado } from '../../shared/security/acesso'
import { configuracoesRepository } from './configuracoes.repository'
import {
  CHAVES_DO_TOTEM,
  paraOPainel,
  type ConfiguracoesDoPainel,
  type MudancaDasConfiguracoes,
} from './configuracoes.schemas'

// Quem chama já passou pelo `authorize('configuracoes:gerenciar')`: só o Super Admin. O `usuario` é quem está
// logado, o autor da linha da auditoria.

export const configuracoesService = {
  /** As configurações que mudam pelo painel. */
  async ler(): Promise<ConfiguracoesDoPainel> {
    return paraOPainel(await configuracoesRepository.ler())
  },

  /**
   * Muda só o que veio no pedido, já dentro da faixa, e devolve tudo como ficou. Vale na próxima abertura da
   * pesquisa, que lê as configurações a cada vez. Um pedido que não muda nada responde igual, sem gravar.
   */
  async mudar(
    usuario: UsuarioAutenticado,
    { totem }: MudancaDasConfiguracoes,
    ip: string | null,
  ): Promise<ConfiguracoesDoPainel> {
    const novos = {
      [CHAVES_DO_TOTEM.reinicioSegundos]: totem.reinicioSegundos,
      [CHAVES_DO_TOTEM.inatividadeSegundos]: totem.inatividadeSegundos,
    }
    return paraOPainel(await configuracoesRepository.mudar(novos, autorDe(usuario, ip)))
  },
}
