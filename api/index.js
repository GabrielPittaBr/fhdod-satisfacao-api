// Função da Vercel com a API inteira: o vercel.json manda todas as rotas para cá, e o Express recebe o caminho
// original (/api/health, /api/v1/...). O bundle dist-vercel/vercel.js sai do build da Vercel
// (tsup.vercel.config.ts). A Vercel roda as funções em produção; o NODE_ENV vem antes do app, que o valida ao
// carregar.
process.env.NODE_ENV ??= 'production'

const { default: app } = await import('../dist-vercel/vercel.js')

export default app
