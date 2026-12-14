-- Impressões de etiquetas são histórico (regra ET3): somente INSERT. Mesma função de 0001.
CREATE TRIGGER impressoes_etiquetas_somente_insercao
  BEFORE UPDATE OR DELETE ON impressoes_etiquetas
  FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
CREATE TRIGGER impressoes_etiquetas_sem_truncate
  BEFORE TRUNCATE ON impressoes_etiquetas
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
CREATE TRIGGER impressoes_etiquetas_itens_somente_insercao
  BEFORE UPDATE OR DELETE ON impressoes_etiquetas_itens
  FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
CREATE TRIGGER impressoes_etiquetas_itens_sem_truncate
  BEFORE TRUNCATE ON impressoes_etiquetas_itens
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_historico();
