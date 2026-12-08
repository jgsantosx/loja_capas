-- Tabelas de histórico são somente-inserção (regras E2 e A8).
-- A função é genérica: na Fase 3 ela também protegerá `movimentacoes`.
CREATE OR REPLACE FUNCTION impedir_alteracao_historico() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A tabela "%" é somente-inserção: % não é permitido', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'P0H01',
          HINT = 'Corrija com um novo registro (estorno ou ajuste), nunca alterando o histórico.';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER auditoria_somente_insercao
  BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
CREATE TRIGGER auditoria_sem_truncate
  BEFORE TRUNCATE ON auditoria
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_historico();
