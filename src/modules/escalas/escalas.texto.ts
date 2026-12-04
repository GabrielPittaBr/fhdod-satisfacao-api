// Como a importação compara os textos da planilha com os do sistema: sem diferença de maiúsculas, acentos,
// espaços e pontuação (docs/escalas.md, seções 2 a 5).

/** O texto só com letras sem acento e números, em minúsculas: `Pronto atendimento` e `PRONTO-ATENDIMENTO` são iguais. */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

/** O registro no conselho para comparar: `CRM-RS 000201` e `crm rs 000201` são o mesmo. */
export function normalizarRegistro(registro: string): string {
  return normalizar(registro).toUpperCase()
}

/** O endereço (slug) tirado do nome do setor: `UTI Adulto` vira `uti-adulto`, no formato que os setores aceitam. */
export function slugDoNome(nome: string): string {
  const slug = nome
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug.length > 0 ? slug : 'setor'
}

/** HH:mm em minutos desde a meia-noite. */
export function minutosDaHora(hora: string): number {
  const [horas = 0, minutos = 0] = hora.split(':').map(Number)
  return horas * 60 + minutos
}

/** Minutos desde a meia-noite (de 0 a 1439) em HH:mm. */
export function horaDosMinutos(minutos: number): string {
  const dentroDoDia = ((minutos % 1440) + 1440) % 1440
  const horas = Math.floor(dentroDoDia / 60)
  return `${String(horas).padStart(2, '0')}:${String(dentroDoDia % 60).padStart(2, '0')}`
}
