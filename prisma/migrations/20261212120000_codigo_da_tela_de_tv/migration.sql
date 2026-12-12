-- O código de 6 números que ativa uma tela de TV (ticket 37): o painel gera, a TV digita e recebe um token novo.
-- Só o HMAC-SHA256 do código, com uma chave do servidor, e a validade. As telas que já existem ficam sem código e
-- com o mesmo token.

-- AlterTable
ALTER TABLE "tv_telas" ADD COLUMN     "codigo_expira_em" TIMESTAMPTZ(3),
ADD COLUMN     "codigo_hash" VARCHAR(64);

-- CreateIndex
CREATE UNIQUE INDEX "tv_telas_codigo_hash_key" ON "tv_telas"("codigo_hash");

-- O código e a validade andam juntos: os dois preenchidos ou os dois nulos.
ALTER TABLE "tv_telas" ADD CONSTRAINT "tv_telas_codigo_check"
  CHECK (("codigo_hash" IS NULL) = ("codigo_expira_em" IS NULL));
