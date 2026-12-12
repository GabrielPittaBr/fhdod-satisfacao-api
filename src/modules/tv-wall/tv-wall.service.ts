import { autorDe } from '../../database/auditoria'
import { ehErroDoPrisma } from '../../database/erros'
import { AppError } from '../../shared/errors/app-error'
import type { FiltrosDoDashboard } from '../../shared/http/filtros-do-painel'
import {
  dataDoDia,
  diaDoCalendario,
  hojeEmBrasilia,
  segundaDaSemana,
  somarDias,
} from '../../shared/rules/calendario'
import { SORTEIOS_DO_CODIGO_DA_TELA, VALIDADE_DO_CODIGO_DA_TELA_MS } from '../../shared/rules/codigo-da-tela'
import { destacarPontos } from '../../shared/rules/ranking-de-pontos'
import type { TelaAutenticada, UsuarioAutenticado } from '../../shared/security/acesso'
import { codigoDaTela } from '../../shared/security/codigo-da-tela'
import { gerarTokenOpaco, hashDoToken } from '../../shared/security/tokens'
import { dashboardService } from '../dashboard/dashboard.service'
import { tvWallRepository, type CodigoGravado } from './tv-wall.repository'
import {
  DIAS_DOS_INDICADORES,
  MENSAGEM_CODIGO_DE_TELA_DESATIVADA,
  MENSAGEM_CODIGO_NAO_VALE,
  MENSAGEM_TELA_INATIVA,
  MENSAGEM_TELA_NAO_ENCONTRADA,
  MINUTOS_ENTRE_ACESSOS,
  SEMANAS_DA_EVOLUCAO,
  type CodigoDaTelaGerado,
  type CodigoDaTelaTv,
  type DadosDaNovaTela,
  type IndicadoresTv,
  type TelaTv,
  type TelaTvAtivada,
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

/** Um código sorteado: o que só aparece na resposta (`codigo`) e o que vai para o banco (`gravado`). */
interface CodigoSorteado {
  codigo: CodigoDaTelaTv
  gravado: CodigoGravado
}

function sortearCodigo(agora: Date): CodigoSorteado {
  const codigoDeAcesso = codigoDaTela.sortear()
  const expiraEm = new Date(agora.getTime() + VALIDADE_DO_CODIGO_DA_TELA_MS)
  return {
    codigo: { codigoDeAcesso, expiraEm: expiraEm.toISOString() },
    gravado: { codigoHash: codigoDaTela.hash(codigoDeAcesso), codigoExpiraEm: expiraEm },
  }
}

/**
 * Grava a tela com um código sorteado. Se o número já for o de outra tela que ainda vale (o índice único recusa
 * com `P2002`, e a transação não grava nada), sorteia outro, sem erro para quem pediu, até
 * `SORTEIOS_DO_CODIGO_DA_TELA` vezes. O código vencido não ocupa o número: o repository o solta antes.
 */
async function comCodigoNovo<T>(gravar: (codigo: CodigoSorteado) => Promise<T>): Promise<T> {
  for (let sorteio = 1; ; sorteio++) {
    try {
      return await gravar(sortearCodigo(new Date()))
    } catch (erro) {
      if (!ehErroDoPrisma(erro, 'valorRepetido') || sorteio >= SORTEIOS_DO_CODIGO_DA_TELA) throw erro
    }
  }
}

export const tvWallService = {
  /** Todas as telas, ativas e desativadas, em ordem alfabética, sem o token nem o código. */
  listar(): Promise<TelaTv[]> {
    return tvWallRepository.listar(new Date())
  },

  /**
   * Cria a tela, já ativa, com um token aleatório e um código de ativação, que só saem nesta resposta: o banco
   * guarda os hashes, e nenhum dos dois pode ser mostrado de novo. Quem criou fica em `criado_por_id` e na
   * auditoria, que guarda o nome da tela e nunca o token nem o código.
   */
  async criar(
    usuario: UsuarioAutenticado,
    { nome }: DadosDaNovaTela,
    ip: string | null,
  ): Promise<TelaTvCriada> {
    const token = gerarTokenOpaco()
    const tokenHash = hashDoToken(token)
    return comCodigoNovo(async ({ codigo, gravado }) => {
      const tela = await tvWallRepository.criar(
        { nome, tokenHash, criadoPorId: usuario.id, ...gravado },
        new Date(),
        autorDe(usuario, ip),
      )
      return { tela, token, codigo }
    })
  },

  /**
   * Gera outro código para a tela, que vale `MINUTOS_DO_CODIGO_DA_TELA` minutos e uma vez só. O anterior deixa
   * de valer na hora; o token de agora continua valendo até o código novo ser usado. Tela desativada dá 409, e
   * inexistente, 404. A geração vai para a auditoria, sem o código.
   */
  async gerarCodigo(usuario: UsuarioAutenticado, id: number, ip: string | null): Promise<CodigoDaTelaGerado> {
    return comCodigoNovo(async ({ codigo, gravado }) => {
      const recusa = await tvWallRepository.gravarCodigo(id, gravado, new Date(), autorDe(usuario, ip))
      if (recusa === 'inexistente') throw AppError.naoEncontrado(MENSAGEM_TELA_NAO_ENCONTRADA)
      if (recusa === 'desativada') throw AppError.conflito(MENSAGEM_CODIGO_DE_TELA_DESATIVADA)
      return { codigo }
    })
  },

  /**
   * A TV troca o código por um token novo, só dela, que toma o lugar do anterior: uma tela é uma TV. O código sai
   * e o último acesso passa para agora, na mesma gravação. Código que não existe, vencido, já usado ou de tela
   * desativada: sempre o mesmo 404. Devolve também o ID da tela, para o log.
   */
  async ativar(
    codigoDeAcesso: string,
    agora = new Date(),
  ): Promise<{ ativada: TelaTvAtivada; telaId: number }> {
    const token = gerarTokenOpaco()
    const telaId = await tvWallRepository.ativarPeloCodigo(
      codigoDaTela.hash(codigoDeAcesso),
      hashDoToken(token),
      agora,
    )
    if (telaId === null) throw AppError.naoEncontrado(MENSAGEM_CODIGO_NAO_VALE)
    return { ativada: { token }, telaId }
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
