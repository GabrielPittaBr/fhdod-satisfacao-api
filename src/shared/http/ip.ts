import type { Request } from 'express'
import { isIP } from 'node:net'
import { demonstracaoLigada } from '../security/demonstracao'

/**
 * IP de quem fez a requisição, para a auditoria do painel (o do paciente nunca é gravado). Atrás do Caddy,
 * vem do X-Forwarded-For (`trust proxy`). Um valor que não é IP, como um cabeçalho forjado sem o proxy na
 * frente, vira `null`: a coluna `inet` recusaria gravá-lo.
 *
 * Com a entrada de demonstração ligada, o IP não é gravado: o Registro de ações do Super Admin de demonstração
 * fica aberto a qualquer visitante, que veria o IP de todos os outros. O limite de tentativas não usa esta
 * função e continua contando por IP.
 */
export function ipDaRequisicao(req: Request): string | null {
  if (demonstracaoLigada()) return null
  const ip = req.ip
  return ip && isIP(ip) ? ip : null
}
