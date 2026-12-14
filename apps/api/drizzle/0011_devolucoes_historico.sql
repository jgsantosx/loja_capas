-- Itens devolvidos e vales usados são histórico: somente INSERT. Mesma função de 0001.
CREATE TRIGGER devolucoes_itens_somente_insercao
  BEFORE UPDATE OR DELETE ON devolucoes_itens
  FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
CREATE TRIGGER devolucoes_itens_sem_truncate
  BEFORE TRUNCATE ON devolucoes_itens
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
CREATE TRIGGER vendas_vales_somente_insercao
  BEFORE UPDATE OR DELETE ON vendas_vales
  FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
CREATE TRIGGER vendas_vales_sem_truncate
  BEFORE TRUNCATE ON vendas_vales
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
-- A devolução só muda uma vez: de CONFIRMADA para CANCELADA, preenchendo o cancelamento.
-- Valores, itens e restituição nunca mudam; devolução não é excluída.
CREATE OR REPLACE FUNCTION devolucoes_somente_cancelamento() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Devolução não pode ser excluída, apenas cancelada'
      USING ERRCODE = 'P0H01';
  END IF;
  IF OLD.status <> 'CONFIRMADA' OR NEW.status <> 'CANCELADA'
     OR (to_jsonb(NEW) - ARRAY['status', 'cancelado_por', 'cancelado_em', 'motivo_cancelamento'])
        IS DISTINCT FROM
        (to_jsonb(OLD) - ARRAY['status', 'cancelado_por', 'cancelado_em', 'motivo_cancelamento']) THEN
    RAISE EXCEPTION 'Devolução confirmada só pode ser cancelada, uma única vez'
      USING ERRCODE = 'P0H01';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER devolucoes_somente_cancelamento
  BEFORE UPDATE OR DELETE ON devolucoes
  FOR EACH ROW EXECUTE FUNCTION devolucoes_somente_cancelamento();
--> statement-breakpoint
CREATE TRIGGER devolucoes_sem_truncate
  BEFORE TRUNCATE ON devolucoes
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_historico();
