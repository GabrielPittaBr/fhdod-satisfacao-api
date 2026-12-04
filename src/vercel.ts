import { createApp } from './app'

// Entrada da API na Vercel: o app sem o listen. A função api/index.js o exporta, e a Vercel o chama a cada
// requisição. Fora da Vercel, quem sobe a API continua sendo o src/server.ts.
export default createApp()
