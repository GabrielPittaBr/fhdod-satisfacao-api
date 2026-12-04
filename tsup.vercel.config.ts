import { defineConfig } from 'tsup'

// Build da API para a Vercel: só o app (src/vercel.ts), num arquivo, com o cliente gerado do Prisma dentro. As
// dependências do package.json ficam de fora e são lidas do node_modules, que a Vercel copia para a função.
//
// A exceção é o pdfmake, que entra no bundle com o pdfkit e as dependências dele: o pdfkit (CommonJS) dá
// require() no fontkit e no linebreak, que só existem como ESM, e o carregador da Vercel não aceita esse
// require(). No bundle, o esbuild resolve tudo antes. O banner dá ao código CommonJS embutido o require, o
// __filename e o __dirname que ele espera e que um módulo ESM não tem.
export default defineConfig({
  entry: { vercel: 'src/vercel.ts' },
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  outDir: 'dist-vercel',
  clean: true,
  sourcemap: true,
  noExternal: ['pdfmake'],
  banner: {
    js: [
      "import { createRequire as __criarRequire } from 'node:module'",
      "import { fileURLToPath as __caminhoDaUrl } from 'node:url'",
      "import { dirname as __pastaDe } from 'node:path'",
      'const require = __criarRequire(import.meta.url)',
      'const __filename = __caminhoDaUrl(import.meta.url)',
      'const __dirname = __pastaDe(__filename)',
    ].join(';\n'),
  },
})
