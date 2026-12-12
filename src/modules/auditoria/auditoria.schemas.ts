import { z } from 'zod'
import { ACOES_DA_AUDITORIA } from '../../shared/constants/acoes-da-auditoria'
import { canalSchema } from '../../shared/http/canal'
import {
  baseDataSchema,
  CAMPOS_DOS_FILTROS_DO_PAINEL,
  periodoEmOrdem,
} from '../../shared/http/filtros-do-painel'
import { paginacaoSchema } from '../../shared/http/pagination'
import { idSchema } from '../../shared/http/parametros'
import { perfilSchema } from '../auth/auth.schemas'

// O registro de ações (ticket 23): quem fez, o quê, sobre o quê, o que mudou e quando. A API resolve os nomes
// (setores, categorias, perguntas, turnos, telas e pessoas): nenhuma linha traz um ID para o front procurar.
// Os códigos do contrato (perfil, tipo de pergunta, canal) continuam códigos, que o front traduz.

export const MENSAGEM_ACAO_INVALIDA = 'Escolha uma das ações do registro'

export const acaoDaAuditoriaSchema = z.enum(ACOES_DA_AUDITORIA, { error: MENSAGEM_ACAO_INVALIDA }).meta({
  id: 'AcaoDaAuditoria',
  description:
    'O que aconteceu. `login` e `troca_de_senha` são de quem usa o painel; as de pergunta e a das sugestões do ' +
    'comentário, do Super Admin e do Gestor; as exportações, de quem pode exportar; `revelacao_de_telefone` ' +
    'e as do atendimento dos pedidos de retorno (assumir, registrar a ligação, devolver e encerrar), do Super Admin ' +
    'e da Ouvidoria; as de usuário, setor, categoria, turno, tela de TV e configurações, do Super Admin.',
})

/** Os campos que uma ação muda, com os mesmos nomes do contrato; o front dá um nome a cada um. */
export const CAMPOS_DAS_MUDANCAS = [
  'texto',
  'categoria',
  'tipo',
  'opcoes',
  'sugestoes',
  'sugestoesDeElogio',
  'sugestoesDeReclamacao',
  'sugestoesDeSugestao',
  'sugestoesDeOutro',
  'ordem',
  'nome',
  'email',
  'perfil',
  'setores',
  'slug',
  'descricao',
  'horaInicio',
  'horaFim',
  'ativa',
  'ativo',
  'totemReinicioSegundos',
  'totemInatividadeSegundos',
  'npsLimiteBaixa',
  'npsLimiteBaixissima',
  'escalaLimiteBaixa',
  'escalaLimiteBaixissima',
  'escalaMotivoAteNota',
  'textoLimiteCaracteres',
] as const

export type CampoDaMudanca = (typeof CAMPOS_DAS_MUDANCAS)[number]

export const campoDaMudancaSchema = z.enum(CAMPOS_DAS_MUDANCAS).meta({
  id: 'CampoDaMudanca',
  description:
    'O campo que mudou. `categoria`, `setores` e `ordem` vêm com os nomes (a ordem, com os textos das perguntas); ' +
    '`perfil` e `tipo`, com o código do contrato; `ativa` e `ativo`, a situação, com `true` para ativo. ' +
    '`sugestoes` são as do motivo da nota ruim de uma pergunta, e `sugestoesDeElogio`, `sugestoesDeReclamacao`, ' +
    '`sugestoesDeSugestao` e `sugestoesDeOutro`, as de cada tipo de comentário do setor. `totemReinicioSegundos` ' +
    'e `totemInatividadeSegundos` são os tempos do totem, em segundos. `npsLimiteBaixa`, `npsLimiteBaixissima`, ' +
    '`escalaLimiteBaixa` e `escalaLimiteBaixissima` são os limites de nota; `escalaMotivoAteNota`, até que nota de 1 ' +
    'a 5 perguntar o motivo; `textoLimiteCaracteres`, o tamanho máximo dos textos da pesquisa.',
})

export const valorDaMudancaSchema = z
  .union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.null()])
  .meta({
    id: 'ValorDaMudanca',
    description:
      'O valor de um campo antes ou depois da ação: texto, número, sim ou não, uma lista de textos (as opções, ' +
      'as sugestões, os setores ou a ordem das perguntas) ou `null`, quando o campo não tinha valor.',
  })

export type ValorDaMudanca = z.output<typeof valorDaMudancaSchema>

export const mudancaSchema = z
  .object({
    campo: campoDaMudancaSchema,
    antes: valorDaMudancaSchema.meta({ description: 'O valor de antes; `null` numa criação.' }),
    depois: valorDaMudancaSchema,
  })
  .meta({
    id: 'MudancaDaAcao',
    description: 'Um campo que a ação mudou ou, numa criação, um campo do que foi criado.',
  })

export type Mudanca = z.output<typeof mudancaSchema>

/** Sobre o que a ação foi: o tipo do registro. */
export const TIPOS_DE_ALVO = [
  'usuario',
  'pergunta',
  'setor',
  'categoria',
  'turno',
  'tela_de_tv',
  'resposta',
] as const

export type TipoDoAlvo = (typeof TIPOS_DE_ALVO)[number]

export const alvoSchema = z
  .object({
    tipo: z.enum(TIPOS_DE_ALVO).meta({
      id: 'TipoDoAlvo',
      description:
        'O registro da ação. A nova ordem das perguntas e as sugestões do comentário são sobre o `setor`; a ' +
        'revelação do telefone e o atendimento de um pedido de retorno, sobre a `resposta` do pedido.',
    }),
    id: z.number().int(),
    nome: z
      .string()
      .nullable()
      .meta({
        description:
          'Um nome para ler, como está hoje: o texto da pergunta, o nome do setor, da pessoa, da categoria, do ' +
          'turno ou da tela. A tela de TV excluída fica com o nome que tinha ao ser excluída. `null` na resposta, ' +
          'que não tem nome.',
      }),
  })
  .meta({ id: 'AlvoDaAcao', description: 'Sobre o que a ação foi.' })

export type Alvo = z.output<typeof alvoSchema>

const referenciaSchema = z.object({ id: z.number().int(), nome: z.string() })

export const setorDaAcaoSchema = referenciaSchema.meta({
  id: 'SetorDaAcao',
  description: 'Um setor que a ação envolve, com o nome de hoje.',
})

export type SetorDaAcao = z.output<typeof setorDaAcaoSchema>

export const autorSchema = z
  .object({ id: z.number().int(), nome: z.string(), perfil: perfilSchema })
  .meta({ id: 'AutorDaAcao', description: 'Quem fez a ação, com o nome e o perfil de hoje.' })

export type AutorDaAcao = z.output<typeof autorSchema>

export const exportacaoAuditadaSchema = z
  .object({
    filtros: z.object({
      inicio: z.iso.date(),
      fim: z.iso.date(),
      base: baseDataSchema,
      setor: referenciaSchema
        .nullable()
        .meta({ description: 'O setor do filtro; `null` sem filtro de setor.' }),
      turno: referenciaSchema
        .nullable()
        .meta({ description: 'O turno do filtro; `null` sem filtro de turno.' }),
      canal: canalSchema.nullable().meta({ description: 'O canal do filtro; `null` sem filtro de canal.' }),
    }),
    respostas: z.number().int().meta({ description: 'Quantas avaliações o arquivo cobriu.' }),
    comTelefones: z.boolean().meta({ description: 'O arquivo levou os telefones completos.' }),
    telefones: z.number().int().nullable().meta({
      description:
        'Quantos telefones foram, na exportação detalhada; `null` no resumo, que nunca tem telefone.',
    }),
  })
  .meta({
    id: 'ExportacaoAuditada',
    description: 'Os filtros de um arquivo exportado e se ele levou telefones.',
  })

export type ExportacaoAuditada = z.output<typeof exportacaoAuditadaSchema>

export const acaoRegistradaSchema = z
  .object({
    id: z.number().int(),
    criadoEm: z.iso
      .datetime()
      .meta({ description: 'Quando, em UTC; o front mostra no horário de Brasília.' }),
    acao: acaoDaAuditoriaSchema,
    autor: autorSchema.nullable().meta({ description: 'Quem fez; `null` só numa linha sem autor.' }),
    alvo: alvoSchema.nullable().meta({
      description: 'Sobre o quê; `null` nas exportações e nas configurações, que não são de um registro.',
    }),
    setores: z.array(setorDaAcaoSchema).meta({
      description:
        'Os setores que a ação envolve, em ordem alfabética; vazio na ação sem setor, como o login.',
    }),
    mudancas: z.array(mudancaSchema).meta({
      description:
        'Só os campos que mudaram, com o antes e o depois; numa criação, o que foi criado. Vazio no login, na ' +
        'troca e na redefinição de senha, nas exportações, na revelação do telefone e no atendimento dos pedidos de ' +
        'retorno, que têm o próprio histórico em `/contatos/{id}`. Nunca traz senha, token, telefone ou texto do ' +
        'paciente.',
    }),
    exportacao: exportacaoAuditadaSchema
      .nullable()
      .meta({ description: 'Só nas exportações; `null` nas outras ações.' }),
    ip: z
      .string()
      .nullable()
      .optional()
      .meta({
        description:
          'O IP de quem fez, só para o Super Admin; para o Gestor, o campo não vem. `null` quando a requisição não ' +
          'trouxe um IP válido.',
      }),
  })
  .meta({
    id: 'AcaoRegistrada',
    description: 'Uma ação do registro: quem fez, o quê, sobre o quê, o que mudou e quando.',
  })

export type AcaoRegistrada = z.output<typeof acaoRegistradaSchema>

export const pessoaDaAuditoriaSchema = referenciaSchema.meta({
  id: 'PessoaDaAuditoria',
  description: 'Alguém que aparece como autor nas ações que a pessoa logada pode ver.',
})

export type PessoaDaAuditoria = z.output<typeof pessoaDaAuditoriaSchema>

// ---------- Requisições ----------

const listaQuery = z
  .object({
    inicio: CAMPOS_DOS_FILTROS_DO_PAINEL.inicio.meta({
      description:
        'Primeiro dia do período, em AAAA-MM-DD no horário de Brasília, incluído. Sem ele, desde o início.',
    }),
    fim: CAMPOS_DOS_FILTROS_DO_PAINEL.fim.meta({
      description:
        'Último dia do período, em AAAA-MM-DD no horário de Brasília, incluído. Sem ele, até agora.',
    }),
    usuarioId: idSchema
      .optional()
      .meta({ description: 'Só as ações desta pessoa (a lista de `/auditoria/pessoas`).' }),
    acao: acaoDaAuditoriaSchema.optional(),
    setorId: idSchema.optional().meta({
      description:
        'Só as ações que envolvem este setor. O Gestor que pede um setor que não é seu recebe 403. Sem ele, todas ' +
        'as que a pessoa pode ver.',
    }),
    pagina: paginacaoSchema.shape.pagina,
    porPagina: paginacaoSchema.shape.porPagina,
  })
  .superRefine(periodoEmOrdem)

export const listarAuditoria = { query: listaQuery }

export type FiltrosDaAuditoria = z.output<typeof listaQuery>
