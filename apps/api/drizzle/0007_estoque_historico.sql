-- Movimentações são histórico: somente INSERT (regra E2). Mesma função da auditoria (0001).
CREATE TRIGGER movimentacoes_somente_insercao
  BEFORE UPDATE OR DELETE ON movimentacoes
  FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
CREATE TRIGGER movimentacoes_sem_truncate
  BEFORE TRUNCATE ON movimentacoes
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_historico();
