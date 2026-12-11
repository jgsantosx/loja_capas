-- Itens e pagamentos da venda são histórico: somente INSERT (regra V3). Mesma função de 0001.
CREATE TRIGGER vendas_itens_somente_insercao
  BEFORE UPDATE OR DELETE ON vendas_itens
  FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
CREATE TRIGGER vendas_itens_sem_truncate
  BEFORE TRUNCATE ON vendas_itens
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
CREATE TRIGGER vendas_pagamentos_somente_insercao
  BEFORE UPDATE OR DELETE ON vendas_pagamentos
  FOR EACH ROW EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
CREATE TRIGGER vendas_pagamentos_sem_truncate
  BEFORE TRUNCATE ON vendas_pagamentos
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_historico();
--> statement-breakpoint
-- A venda em si só muda uma vez: de FINALIZADA para CANCELADA, preenchendo o cancelamento
-- (regra V6). Valores, itens, vendedor e número nunca mudam; venda não é excluída.
CREATE OR REPLACE FUNCTION vendas_somente_cancelamento() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Venda não pode ser excluída, apenas cancelada'
      USING ERRCODE = 'P0H01';
  END IF;
  IF OLD.status <> 'FINALIZADA' OR NEW.status <> 'CANCELADA'
     OR (to_jsonb(NEW) - ARRAY['status', 'cancelado_por', 'cancelado_em', 'motivo_cancelamento',
                               'cancelamento_autorizado_por'])
        IS DISTINCT FROM
        (to_jsonb(OLD) - ARRAY['status', 'cancelado_por', 'cancelado_em', 'motivo_cancelamento',
                               'cancelamento_autorizado_por']) THEN
    RAISE EXCEPTION 'Venda finalizada só pode ser cancelada, uma única vez'
      USING ERRCODE = 'P0H01';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER vendas_somente_cancelamento
  BEFORE UPDATE OR DELETE ON vendas
  FOR EACH ROW EXECUTE FUNCTION vendas_somente_cancelamento();
--> statement-breakpoint
CREATE TRIGGER vendas_sem_truncate
  BEFORE TRUNCATE ON vendas
  FOR EACH STATEMENT EXECUTE FUNCTION impedir_alteracao_historico();
