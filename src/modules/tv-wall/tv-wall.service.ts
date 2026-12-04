import { autorDe } from '../../database/auditoria'
import { AppError } from '../../shared/errors/app-error'
import type { FiltrosDoDashboard } from '../../shared/http/filtros-do-painel'
import {
  dataDoDia,
  diaDoCalendario,
  hojeEmBrasilia,
  segundaDaSemana,
  somarDias,
} from '../../shared/rules/calendario'
import { destacarPontos } from '../../shared/rules/ranking-de-pontos'
import type { TelaAutenticada, UsuarioAutenticado } from '../../shared/security/acesso'
import { gerarTokenOpaco, hashDoToken } from '../../shared/security/tokens'
import { dashboardService } from '../dashboard/dashboard.service'
import { tvWallRepository } from './tv-wall.repository'
import {
  DIAS_DOS_INDICADORES,
  MENSAGEM_TELA_INATIVA,
  MENSAGEM_TELA_NAO_ENCONTRADA,
  MINUTOS_ENTRE_ACESSOS,
  SEMANAS_DA_EVOLUCAO,
  type DadosDaNovaTela,
  type IndicadoresTv,
  type TelaTv,
  type TelaTvCriada,
} from './tv-wall.schemas'

/** A TV junta todos os setores: os indicadores dela não têm o escopo de nenhum usuário. */
const TODOS_OS_SETORES = null

/**
 * Os períodos da TV, todos pela data do atendimento e até hoje no horário de Brasília: os `DIAS_DOS_INDICADORES`
 * dias até hoje, contando hoje, do resumo, do NPS por setor e dos destaques, e as `SEMANAS_DA_EVOLUCAO` semanas até
 * a atual, cada uma de segunda a domingo e a primeira inteira. A janela móvel, e não o mês corrente, deixa a TV com
 * números também nos primeiros dias do mês, quando o mês ainda não tem nenhuma resposta.
 */
function periodosDaTv(agora: Date): Record<'ultimosDias' | 'semanas', FiltrosDoDashboard> {
  const hoje = hojeEmBrasilia(agora)
  const segundaDestaSemana = dataDoDia(segundaDaSemana(diaDoCalendario(hoje)))
  const ate = (inicio: string): FiltrosDoDashboard => ({ inicio, fim: hoje, base: 'ATENDIMENTO' })
  return {
    ultimosDias: ate(somarDias(hoje, -(DIAS_DOS_INDICADORES - 1))),
    semanas: ate(somarDias(segundaDestaSemana, -7 * (SEMANAS_DA_EVOLUCAO - 1))),
  }
}

export const tvWallService = {
  /** Todas as telas, ativas e desativadas, em ordem alfabética, sem o token. */
  listar(): Promise<TelaTv[]> {
    return tvWallRepository.listar()
  },

  /**
   * Cria a tela, já ativa, com um token aleatório que só sai nesta resposta: o banco guarda o hash, e o link
   * não pode ser mostrado de novo. Quem criou fica em `criado_por_id` e na auditoria, que guarda o nome da tela e
   * nunca o token.
   */
  async criar(
    usuario: UsuarioAutenticado,
    { nome }: DadosDaNovaTela,
    ip: string | null,
  ): Promise<TelaTvCriada> {
    const token = gerarTokenOpaco()
    const tela = await tvWallRepository.criar(
      { nome, tokenHash: hashDoToken(token), criadoPorId: usuario.id },
      autorDe(usuario, ip),
    )
    return { tela, token }
  },

  /**
   * Ativa ou desativa. A tela desativada para de abrir na consulta seguinte da TV, porque cada consulta confere
   * a tela no banco; ativada de novo, o mesmo link volta a abrir. A mudança vai para a auditoria. Tela
   * inexistente dá 404.
   */
  async alterarStatus(
    usuario: UsuarioAutenticado,
    id: number,
    ativa: boolean,
    ip: string | null,
  ): Promise<void> {
    if (!(await tvWallRepository.alterarStatus(id, ativa, autorDe(usuario, ip)))) {
      throw AppError.naoEncontrado(MENSAGEM_TELA_NAO_ENCONTRADA)
    }
  },

  /**
   * Exclui a tela, ativa ou desativada: ela sai do banco, porque não está no histórico de nada, e o link para na
   * consulta seguinte da TV, que não acha mais o token. A auditoria guarda o nome, a situação, a criação e o
   * último acesso. Tela inexistente dá 404.
   */
  async excluir(usuario: UsuarioAutenticado, id: number, ip: string | null): Promise<void> {
    if (!(await tvWallRepository.excluir(id, autorDe(usuario, ip)))) {
      throw AppError.naoEncontrado(MENSAGEM_TELA_NAO_ENCONTRADA)
    }
  },

  /**
   * A tela de um token. Sem token, com um que não existe (também o de uma tela excluída) ou de uma tela
   * desativada, 401, sempre com a mesma mensagem. O último acesso é gravado se a tela nunca foi aberta ou se o último foi há `MINUTOS_ENTRE_ACESSOS`
   * minutos ou mais.
   */
  async autenticarTela(token: string | undefined, agora = new Date()): Promise<TelaAutenticada> {
    const tela = token ? await tvWallRepository.buscarPeloToken(hashDoToken(token)) : null
    if (!tela?.ativa) throw AppError.naoAutenticado(MENSAGEM_TELA_INATIVA)

    const ultimoAte = new Date(agora.getTime() - MINUTOS_ENTRE_ACESSOS * 60_000)
    if (tela.ultimoAcessoEm === null || tela.ultimoAcessoEm <= ultimoAte) {
      await tvWallRepository.registrarAcesso(tela.id, agora, ultimoAte)
    }
    return { id: tela.id, nome: tela.nome }
  },

  /**
   * Os números gerais da TV, de todos os setores, com as mesmas contas do dashboard. Cada campo é copiado um a
   * um: nada além das contagens e das médias do contrato chega à TV, que nunca recebe comentário, telefone ou
   * texto escrito pelo paciente.
   */
  async indicadores(tela: TelaAutenticada, agora = new Date()): Promise<IndicadoresTv> {
    const periodos = periodosDaTv(agora)
    const [mes, setores, evolucao, pontos] = await Promise.all([
      dashboardService.resumo(periodos.ultimosDias, TODOS_OS_SETORES),
      dashboardService.npsPorSetor(periodos.ultimosDias, TODOS_OS_SETORES),
      dashboardService.evolucao({ ...periodos.semanas, granularidade: 'SEMANA' }, TODOS_OS_SETORES),
      dashboardService.pontosAvaliados(periodos.ultimosDias, TODOS_OS_SETORES),
    ])
    return {
      tela: tela.nome,
      geradoEm: agora.toISOString(),
      mes: {
        nps: mes.nps,
        total: mes.total,
        promotores: mes.promotores,
        neutros: mes.neutros,
        detratores: mes.detratores,
        mediaEscala: mes.mediaEscala,
      },
      npsPorSetor: setores.map(({ setor, nps, total }) => ({ setor, nps, total })),
      evolucao: evolucao.map(({ periodo, nps, total }) => ({ periodo, nps, total })),
      destaques: destacarPontos(pontos).map(({ setor, categoria, media, percentual45 }) => ({
        setor,
        categoria,
        media,
        percentual45,
      })),
    }
  },
}
