-- Normalização de nomes para unicidade e busca: minúsculas, sem acentos, espaços simples.
-- Mesmo critério de `normalizarChave` em packages/shared (regra K5: "Preto" = "PRETO" = "preto").
CREATE EXTENSION IF NOT EXISTS unaccent;
--> statement-breakpoint
-- unaccent() não é IMMUTABLE; com o dicionário explícito pode ser usado em colunas geradas e índices.
CREATE OR REPLACE FUNCTION normalizar_texto(texto text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN lower(regexp_replace(btrim(public.unaccent('public.unaccent'::regdictionary, texto)), '\s+', ' ', 'g'));
