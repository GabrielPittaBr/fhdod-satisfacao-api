-- O convite de usuário (ticket 36): o link de uso único e o código com que a pessoa cria a primeira senha, no lugar
-- da senha provisória. Uma linha por conta, só com os hashes.

-- CreateTable
CREATE TABLE "convites" (
    "usuario_id" INTEGER NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "codigo_hash" VARCHAR(64) NOT NULL,
    "tentativas" SMALLINT NOT NULL DEFAULT 0,
    "expira_em" TIMESTAMPTZ(3) NOT NULL,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "convites_pkey" PRIMARY KEY ("usuario_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "convites_token_hash_key" ON "convites"("token_hash");

-- AddForeignKey
ALTER TABLE "convites" ADD CONSTRAINT "convites_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

