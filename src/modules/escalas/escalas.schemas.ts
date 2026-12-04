import { z } from 'zod'
import { paginacaoSchema } from '../../shared/http/pagination'
import { idNoCorpo, idParams } from '../../shared/http/parametros'

export const MENSAGEM_ESCALA_NAO_ENCONTRADA = 'Escala não encontrada.'
export const MENSAGEM_ESCALA_JA_CONFIRMADA = 'Esta escala já foi confirmada.'
export const MENSAGEM_PREVIA_DESATUALIZADA =
  'Os turnos ou os setores mudaram depois da prévia. Envie a planilha de novo para ver a prévia atualizada.'
export const MENSAGEM_NADA_PARA_GRAVAR = 'Nenhuma linha da escala ficou para gravar.'
export const MENSAGEM_SEM_ARQUIVO =
  'Envie a planilha .xlsx no corpo do pedido, com o Content-Type do Excel ou application/octet-stream.'

/** Os `Content-Type` aceitos no envio da planilha. */
export const TIPOS_DO_ARQUIVO = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream',
] as const

export const MENSAGENS_DA_CONFIRMACAO = {
  vigenteDesde: 'Use uma data válida, no formato AAAA-MM-DD',
  vigenteDesdeNaEscalaComDatas: 'A escala com datas vale nos dias dela: não informe a data de início.',
  chaveDesconhecida: 'Esta mudança não está na prévia.',
  setorDoJuntar: 'Escolha o setor a que juntar',
  setorInexistente: 'Este setor não existe.',
  desativarForaDaPrevia: 'Só dá para desativar um setor que a prévia mostrou como fora da planilha.',
  juntarADesativado: 'Não dá para juntar a um setor que vai ser desativado.',
} as const

// ---------- Partes da prévia ----------

const horarioSchema = z
  .object({
    inicio: z.string().meta({ description: 'HH:mm.', example: '07:00' }),
    fim: z
      .string()
      .meta({ description: 'HH:mm; menor que o início quando passa da meia-noite.', example: '13:00' }),
  })
  .meta({ id: 'HorarioDaEscala', description: 'Um horário da planilha ou do sistema.' })

export const tipoDaEscalaSchema = z.enum(['SEMANAL', 'DATAS']).meta({
  id: 'TipoEscala',
  description:
    '`SEMANAL`: a planilha tem o dia da semana, e a semana se repete a partir da data de início. `DATAS`: a ' +
    'planilha tem a data de cada plantão, e a escala vale do primeiro ao último dia dela.',
})

export const statusDaEscalaSchema = z.enum(['RASCUNHO', 'CONFIRMADA']).meta({
  id: 'StatusEscala',
  description: '`RASCUNHO`: só a prévia, que não vale para nada. `CONFIRMADA`: gravada, com os plantões.',
})

const propostaDeTurnoSchema = z
  .object({
    chave: z.string().meta({ description: 'Identifica a proposta na confirmação.', example: 'turno-1' }),
    tipo: z.enum(['AJUSTAR', 'CRIAR']).meta({
      description: '`AJUSTAR`: o turno existe com outro horário. `CRIAR`: o turno não existe no sistema.',
    }),
    turnoId: z.number().int().nullable().meta({ description: 'O turno ajustado; `null` no turno novo.' }),
    nome: z.string().meta({ description: 'O nome do turno: o do sistema, ou o da planilha no turno novo.' }),
    sistema: horarioSchema
      .nullable()
      .meta({ description: 'O horário de hoje no sistema; `null` no turno novo.' }),
    planilha: horarioSchema.meta({
      description: 'O horário que mais aparece nas linhas do turno na planilha.',
    }),
    linhas: z.number().int().meta({ description: 'As linhas da planilha com este horário.' }),
  })
  .meta({
    id: 'PropostaDeTurno',
    description:
      'Ajustar o horário de um turno ou criar um turno. Aplicada por padrão; o turno novo aparece na pesquisa.',
  })

const propostaDeSetorSchema = z
  .object({
    chave: z.string().meta({ description: 'Identifica a proposta na confirmação.', example: 'utiadulto' }),
    nome: z.string().meta({ description: 'O nome como está na planilha.', example: 'UTI Adulto' }),
    unidade: z.string().nullable().meta({ description: 'A unidade da aba Setores, se houver.' }),
    descricao: z
      .string()
      .nullable()
      .meta({ description: 'A descrição da aba Setores, que vai para o setor criado.' }),
    linhas: z.number().int().meta({ description: 'As linhas da planilha com este setor.' }),
    sugestao: z
      .object({
        acao: z.enum(['CRIAR', 'JUNTAR']),
        setorId: z.number().int().nullable().meta({ description: 'O setor a que juntar; `null` ao criar.' }),
        nome: z.string().nullable().meta({ description: 'O nome desse setor; `null` ao criar.' }),
      })
      .meta({
        description:
          'Juntar ao setor do sistema com o nome da unidade da aba Setores, se houver; senão, criar o setor, ' +
          'desativado.',
      }),
  })
  .meta({ id: 'PropostaDeSetor', description: 'Um setor da planilha que o sistema não tem.' })

const setorAusenteSchema = z.object({ setorId: z.number().int(), nome: z.string() }).meta({
  id: 'SetorForaDaPlanilha',
  description:
    'Um setor ativo do sistema que não aparece na planilha. Dá para desativá-lo; o padrão é manter.',
})

const turnoDoResumoSchema = z.object({
  id: z.number().int().nullable().meta({ description: 'O turno; `null` no turno que a confirmação cria.' }),
  nome: z.string(),
  plantoes: z.number().int(),
})

const setorDoResumoSchema = z.object({
  id: z.number().int().nullable().meta({ description: 'O setor; `null` no setor que a confirmação cria.' }),
  nome: z.string(),
  plantoes: z.number().int(),
  turnos: z.array(turnoDoResumoSchema).meta({ description: 'Os plantões por turno, na ordem dos turnos.' }),
})

const profissionalDaPreviaSchema = z.object({
  id: z.number().int().nullable().meta({ description: 'O profissional que já existe; `null` no novo.' }),
  nome: z.string(),
  funcao: z.string().nullable(),
  registro: z.string().nullable(),
})

const problemaSchema = z
  .object({
    linha: z
      .number()
      .int()
      .meta({ description: 'O número da linha na planilha; o cabeçalho é a 1.', example: 12 }),
    mensagem: z.string().meta({ example: 'Sem o profissional.' }),
  })
  .meta({ id: 'ProblemaDaLinha', description: 'Um problema que deixa a linha de fora.' })

const avisoSchema = z
  .object({
    linha: z.number().int().nullable().meta({ description: 'O número da linha, ou `null` no aviso geral.' }),
    mensagem: z.string(),
  })
  .meta({ id: 'AvisoDaEscala', description: 'Um aviso que não deixa nada de fora.' })

export const previaSchema = z
  .object({
    id: z.number().int().meta({ description: 'O rascunho, que vai na confirmação.' }),
    arquivoNome: z.string(),
    tipo: tipoDaEscalaSchema,
    importadoEm: z.iso.datetime({ offset: true }),
    periodo: z
      .object({
        vigenteDesde: z.string().nullable(),
        vigenteAte: z.string().nullable(),
      })
      .meta({
        description:
          'Na escala com datas, o primeiro e o último dia. Na semanal, `null`: a data de início é escolhida na ' +
          'confirmação.',
      }),
    resumo: z.object({
      linhas: z.number().int().meta({ description: 'As linhas preenchidas da aba da escala.' }),
      linhasComProblema: z.number().int().meta({ description: 'As que ficam de fora, em `problemas`.' }),
      plantoes: z.number().int().meta({
        description: 'Os plantões, com as mudanças propostas aplicadas: o de 12 horas conta em cada turno.',
      }),
      profissionaisNovos: z.number().int(),
      profissionaisExistentes: z.number().int(),
      setores: z.array(setorDoResumoSchema).meta({ description: 'Os plantões por setor e turno, por nome.' }),
    }),
    propostas: z
      .object({
        turnos: z.array(propostaDeTurnoSchema),
        setoresNovos: z.array(propostaDeSetorSchema),
        setoresAusentes: z.array(setorAusenteSchema),
      })
      .meta({ description: 'Só para o Super Admin; na prévia do Gestor, as listas vêm vazias.' }),
    profissionais: z.object({
      novos: z.array(profissionalDaPreviaSchema),
      existentes: z.array(profissionalDaPreviaSchema),
    }),
    problemas: z.array(problemaSchema),
    avisos: z.array(avisoSchema),
  })
  .meta({
    id: 'PreviaDaEscala',
    description:
      'O que a planilha vai mudar, antes de mudar: nada é gravado até a confirmação, além do rascunho com a prévia.',
  })

export type PreviaDaEscala = z.output<typeof previaSchema>

// ---------- A escala na lista ----------

export const escalaSchema = z
  .object({
    id: z.number().int(),
    tipo: tipoDaEscalaSchema,
    status: statusDaEscalaSchema,
    vigenteDesde: z.string().nullable().meta({
      description: 'A data de início (AAAA-MM-DD); `null` só no rascunho semanal.',
      example: '2026-12-07',
    }),
    vigenteAte: z
      .string()
      .nullable()
      .meta({ description: 'O último dia, na escala com datas; senão, `null`.' }),
    arquivoNome: z.string().meta({ example: 'escala-dezembro.xlsx' }),
    setores: z.array(z.object({ id: z.number().int().nullable(), nome: z.string() })).meta({
      description:
        'Os setores da escala, por nome; para o Gestor, só os dele. No rascunho, o setor que a confirmação ' +
        'criaria vem com `id` `null`.',
    }),
    plantoes: z.number().int().meta({ description: 'Os plantões, nos setores da lista.' }),
    importadoPor: z.object({ id: z.number().int(), nome: z.string() }),
    importadoEm: z.iso.datetime({ offset: true }),
    confirmadoEm: z.iso.datetime({ offset: true }).nullable(),
  })
  .meta({ id: 'Escala', description: 'Uma importação da planilha de escala.' })

export type Escala = z.output<typeof escalaSchema>

export const escalaConfirmadaSchema = escalaSchema
  .extend({
    linhasDeFora: z.number().int().meta({ description: 'As linhas com problema, que não entraram.' }),
    avaliacoesVinculadas: z.number().int().meta({
      description: 'As avaliações dos dias da escala, ligadas à equipe do plantão ou sem plantão.',
    }),
  })
  .meta({ id: 'EscalaConfirmada', description: 'A escala gravada e quantas avaliações ela ligou.' })

export type EscalaConfirmada = z.output<typeof escalaConfirmadaSchema>

// ---------- Requisições ----------

export const listarEscalas = { query: paginacaoSchema }

export const importarEscala = {
  query: z.object({
    arquivo: z
      .string()
      .trim()
      .min(1, 'Informe o nome do arquivo')
      .max(255, 'Use no máximo 255 caracteres')
      .default('escala.xlsx')
      .meta({ description: 'O nome do arquivo, para a lista das escalas.', example: 'escala-dezembro.xlsx' }),
  }),
}

const decisaoDoSetorSchema = z
  .object({
    chave: z.string().max(200),
    acao: z.enum(['CRIAR', 'JUNTAR', 'DEIXAR_DE_FORA']).meta({
      description: '`CRIAR` o setor, desativado; `JUNTAR` as linhas a `setorId`; `DEIXAR_DE_FORA` as linhas.',
    }),
    setorId: idNoCorpo(MENSAGENS_DA_CONFIRMACAO.setorDoJuntar)
      .optional()
      .meta({ description: 'O setor a que juntar; só com `JUNTAR`.' }),
  })
  .refine(({ acao, setorId }) => acao !== 'JUNTAR' || setorId !== undefined, {
    path: ['setorId'],
    message: MENSAGENS_DA_CONFIRMACAO.setorDoJuntar,
  })

const confirmacaoBody = z.object({
  vigenteDesde: z.iso
    .date({ error: MENSAGENS_DA_CONFIRMACAO.vigenteDesde })
    .optional()
    .meta({
      description:
        'Na escala semanal, a partir de quando ela vale (AAAA-MM-DD); o padrão é hoje, no horário de Brasília. ' +
        'Na escala com datas, não vai.',
      example: '2026-12-07',
    }),
  turnos: z
    .array(z.object({ chave: z.string().max(200), aplicar: z.boolean() }))
    .max(100)
    .default([])
    .meta({ description: 'Aplicar ou não cada proposta de turno, pela chave; a que não vier é aplicada.' }),
  setoresNovos: z
    .array(decisaoDoSetorSchema)
    .max(500)
    .default([])
    .meta({ description: 'O que fazer com cada setor novo, pela chave; o que não vier segue a sugestão.' }),
  desativarSetores: z
    .array(idNoCorpo())
    .max(500)
    .default([])
    .meta({ description: 'Os setores fora da planilha a desativar; o padrão é manter todos.' }),
})

export const confirmarEscala = { params: idParams, body: confirmacaoBody }

export type DadosDaConfirmacao = z.output<typeof confirmacaoBody>
