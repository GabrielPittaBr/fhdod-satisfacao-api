-- Liga o RLS (Row Level Security) em todas as tabelas do schema public. É para o banco no Supabase (README, em
-- "Publicação"): lá, a Data API e as chaves públicas do projeto alcançam o schema public, e o RLS sem nenhuma
-- política é a segunda tranca, depois de o papel da API (fhdod_app) ser o dono das tabelas e de ninguém mais ter
-- permissão nelas. A API, dona das tabelas, passa pelo RLS e funciona igual.
--
-- Rode com o papel dono das tabelas, pela URL do Session pooler, depois de cada `pnpm db:deploy`: uma migration
-- que cria uma tabela a deixa sem RLS. Pode rodar mais de uma vez.
--   DATABASE_URL='<URL do Session pooler, com o fhdod_app>' pnpm exec prisma db execute --file infra/banco/ligar-rls.sql

DO $$
DECLARE
  tabela record;
BEGIN
  FOR tabela IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabela.tablename);
  END LOOP;
END $$;
