CREATE TABLE "devolucoes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"loja_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"venda_id" uuid NOT NULL,
	"status" text DEFAULT 'CONFIRMADA' NOT NULL,
	"motivo" text NOT NULL,
	"valor_total" integer NOT NULL,
	"valor_vale" integer NOT NULL,
	"valor_reembolso" integer NOT NULL,
	"forma_reembolso_id" uuid,
	"reembolso_autorizado_por" uuid,
	"chave_idempotencia" uuid NOT NULL,
	"criado_por" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelado_por" uuid,
	"cancelado_em" timestamp with time zone,
	"motivo_cancelamento" text,
	CONSTRAINT "devolucoes_loja_numero_uk" UNIQUE("loja_id","numero"),
	CONSTRAINT "devolucoes_empresa_chave_uk" UNIQUE("empresa_id","chave_idempotencia"),
	CONSTRAINT "devolucoes_status_ck" CHECK (status in ('CONFIRMADA', 'CANCELADA')),
	CONSTRAINT "devolucoes_valores_ck" CHECK (valor_vale >= 0 and valor_reembolso >= 0 and valor_total = valor_vale + valor_reembolso),
	CONSTRAINT "devolucoes_reembolso_ck" CHECK ((valor_reembolso > 0) = (forma_reembolso_id is not null)),
	CONSTRAINT "devolucoes_cancelamento_ck" CHECK ((status = 'CANCELADA') = (cancelado_por is not null and cancelado_em is not null and motivo_cancelamento is not null))
);
--> statement-breakpoint
CREATE TABLE "devolucoes_itens" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"devolucao_id" uuid NOT NULL,
	"venda_item_id" uuid NOT NULL,
	"variacao_id" uuid NOT NULL,
	"quantidade" integer NOT NULL,
	"valor" integer NOT NULL,
	"custo_unitario" numeric(14, 4) NOT NULL,
	"destino" text NOT NULL,
	CONSTRAINT "devolucoes_itens_item_uk" UNIQUE("devolucao_id","venda_item_id"),
	CONSTRAINT "devolucoes_itens_quantidade_ck" CHECK (quantidade > 0),
	CONSTRAINT "devolucoes_itens_valores_ck" CHECK (valor >= 0 and custo_unitario >= 0),
	CONSTRAINT "devolucoes_itens_destino_ck" CHECK (destino in ('ESTOQUE', 'DEFEITO'))
);
--> statement-breakpoint
CREATE TABLE "vendas_vales" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"venda_id" uuid NOT NULL,
	"devolucao_id" uuid NOT NULL,
	"valor" integer NOT NULL,
	CONSTRAINT "vendas_vales_uk" UNIQUE("venda_id","devolucao_id"),
	CONSTRAINT "vendas_vales_valor_ck" CHECK (valor > 0)
);
--> statement-breakpoint
ALTER TABLE "movimentacoes" DROP CONSTRAINT "movimentacoes_tipo_ck";--> statement-breakpoint
ALTER TABLE "movimentacoes" DROP CONSTRAINT "movimentacoes_origem_ck";--> statement-breakpoint
ALTER TABLE "devolucoes" ADD CONSTRAINT "devolucoes_venda_id_vendas_id_fk" FOREIGN KEY ("venda_id") REFERENCES "public"."vendas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devolucoes" ADD CONSTRAINT "devolucoes_forma_reembolso_id_formas_pagamento_id_fk" FOREIGN KEY ("forma_reembolso_id") REFERENCES "public"."formas_pagamento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devolucoes" ADD CONSTRAINT "devolucoes_reembolso_autorizado_por_usuarios_id_fk" FOREIGN KEY ("reembolso_autorizado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devolucoes" ADD CONSTRAINT "devolucoes_criado_por_usuarios_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devolucoes" ADD CONSTRAINT "devolucoes_cancelado_por_usuarios_id_fk" FOREIGN KEY ("cancelado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devolucoes" ADD CONSTRAINT "devolucoes_loja_fk" FOREIGN KEY ("loja_id","empresa_id") REFERENCES "public"."lojas"("id","empresa_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devolucoes_itens" ADD CONSTRAINT "devolucoes_itens_devolucao_id_devolucoes_id_fk" FOREIGN KEY ("devolucao_id") REFERENCES "public"."devolucoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devolucoes_itens" ADD CONSTRAINT "devolucoes_itens_venda_item_id_vendas_itens_id_fk" FOREIGN KEY ("venda_item_id") REFERENCES "public"."vendas_itens"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devolucoes_itens" ADD CONSTRAINT "devolucoes_itens_variacao_id_variacoes_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendas_vales" ADD CONSTRAINT "vendas_vales_venda_id_vendas_id_fk" FOREIGN KEY ("venda_id") REFERENCES "public"."vendas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendas_vales" ADD CONSTRAINT "vendas_vales_devolucao_id_devolucoes_id_fk" FOREIGN KEY ("devolucao_id") REFERENCES "public"."devolucoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "devolucoes_loja_criado_idx" ON "devolucoes" USING btree ("loja_id","criado_em");--> statement-breakpoint
CREATE INDEX "devolucoes_venda_idx" ON "devolucoes" USING btree ("venda_id");--> statement-breakpoint
CREATE INDEX "devolucoes_itens_venda_item_idx" ON "devolucoes_itens" USING btree ("venda_item_id");--> statement-breakpoint
CREATE INDEX "devolucoes_itens_variacao_idx" ON "devolucoes_itens" USING btree ("variacao_id");--> statement-breakpoint
CREATE INDEX "vendas_vales_devolucao_idx" ON "vendas_vales" USING btree ("devolucao_id");--> statement-breakpoint
ALTER TABLE "movimentacoes" ADD CONSTRAINT "movimentacoes_tipo_ck" CHECK (tipo in ('ENTRADA', 'SAIDA', 'AJUSTE', 'ESTORNO', 'VENDA', 'DEVOLUCAO'));--> statement-breakpoint
ALTER TABLE "movimentacoes" ADD CONSTRAINT "movimentacoes_origem_ck" CHECK (origem_tipo in ('ENTRADA', 'SAIDA', 'INVENTARIO', 'VENDA', 'DEVOLUCAO'));