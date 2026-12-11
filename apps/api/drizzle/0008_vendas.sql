CREATE TABLE "autorizacoes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"loja_id" uuid NOT NULL,
	"solicitante_id" uuid NOT NULL,
	"autorizador_id" uuid NOT NULL,
	"acoes" text[] NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"usada_em" timestamp with time zone,
	"venda_id" uuid,
	CONSTRAINT "autorizacoes_uso_ck" CHECK ((usada_em is null) = (venda_id is null)),
	CONSTRAINT "autorizacoes_acoes_ck" CHECK (cardinality(acoes) > 0)
);
--> statement-breakpoint
CREATE TABLE "formas_pagamento" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"nome_chave" text GENERATED ALWAYS AS (normalizar_texto("nome")) STORED,
	"tipo" text NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "formas_pagamento_tipo_ck" CHECK (tipo in ('DINHEIRO', 'PIX', 'DEBITO', 'CREDITO', 'OUTROS'))
);
--> statement-breakpoint
CREATE TABLE "vendas" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"loja_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"status" text DEFAULT 'FINALIZADA' NOT NULL,
	"vendedor_id" uuid NOT NULL,
	"subtotal" integer NOT NULL,
	"desconto_itens" integer NOT NULL,
	"desconto_geral" integer NOT NULL,
	"total" integer NOT NULL,
	"troco" integer DEFAULT 0 NOT NULL,
	"chave_idempotencia" uuid NOT NULL,
	"observacao" text,
	"desconto_autorizado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelado_por" uuid,
	"cancelado_em" timestamp with time zone,
	"motivo_cancelamento" text,
	"cancelamento_autorizado_por" uuid,
	CONSTRAINT "vendas_loja_numero_uk" UNIQUE("loja_id","numero"),
	CONSTRAINT "vendas_empresa_chave_uk" UNIQUE("empresa_id","chave_idempotencia"),
	CONSTRAINT "vendas_status_ck" CHECK (status in ('FINALIZADA', 'CANCELADA')),
	CONSTRAINT "vendas_valores_ck" CHECK (subtotal >= 0 and desconto_itens >= 0 and desconto_geral >= 0 and troco >= 0
          and total >= 0 and total = subtotal - desconto_itens - desconto_geral),
	CONSTRAINT "vendas_cancelamento_ck" CHECK ((status = 'CANCELADA') = (cancelado_por is not null and cancelado_em is not null and motivo_cancelamento is not null))
);
--> statement-breakpoint
CREATE TABLE "vendas_itens" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"venda_id" uuid NOT NULL,
	"variacao_id" uuid NOT NULL,
	"quantidade" integer NOT NULL,
	"preco_unitario" integer NOT NULL,
	"desconto_item" integer NOT NULL,
	"desconto_rateado" integer NOT NULL,
	"total" integer NOT NULL,
	"custo_unitario" numeric(14, 4) NOT NULL,
	CONSTRAINT "vendas_itens_variacao_uk" UNIQUE("venda_id","variacao_id"),
	CONSTRAINT "vendas_itens_quantidade_ck" CHECK (quantidade > 0),
	CONSTRAINT "vendas_itens_valores_ck" CHECK (preco_unitario >= 0 and desconto_item >= 0 and desconto_rateado >= 0 and total >= 0
          and custo_unitario >= 0
          and total = quantidade::bigint * preco_unitario - desconto_item - desconto_rateado)
);
--> statement-breakpoint
CREATE TABLE "vendas_pagamentos" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"venda_id" uuid NOT NULL,
	"forma_pagamento_id" uuid NOT NULL,
	"valor" integer NOT NULL,
	"parcelas" integer DEFAULT 1 NOT NULL,
	"valor_recebido" integer,
	CONSTRAINT "vendas_pagamentos_valor_ck" CHECK (valor > 0),
	CONSTRAINT "vendas_pagamentos_parcelas_ck" CHECK (parcelas between 1 and 24),
	CONSTRAINT "vendas_pagamentos_recebido_ck" CHECK (valor_recebido is null or valor_recebido >= valor)
);
--> statement-breakpoint
ALTER TABLE "autorizacoes" ADD CONSTRAINT "autorizacoes_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autorizacoes" ADD CONSTRAINT "autorizacoes_loja_id_lojas_id_fk" FOREIGN KEY ("loja_id") REFERENCES "public"."lojas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autorizacoes" ADD CONSTRAINT "autorizacoes_solicitante_id_usuarios_id_fk" FOREIGN KEY ("solicitante_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autorizacoes" ADD CONSTRAINT "autorizacoes_autorizador_id_usuarios_id_fk" FOREIGN KEY ("autorizador_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "autorizacoes" ADD CONSTRAINT "autorizacoes_venda_id_vendas_id_fk" FOREIGN KEY ("venda_id") REFERENCES "public"."vendas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "formas_pagamento" ADD CONSTRAINT "formas_pagamento_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendas" ADD CONSTRAINT "vendas_vendedor_id_usuarios_id_fk" FOREIGN KEY ("vendedor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendas" ADD CONSTRAINT "vendas_desconto_autorizado_por_usuarios_id_fk" FOREIGN KEY ("desconto_autorizado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendas" ADD CONSTRAINT "vendas_cancelado_por_usuarios_id_fk" FOREIGN KEY ("cancelado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendas" ADD CONSTRAINT "vendas_cancelamento_autorizado_por_usuarios_id_fk" FOREIGN KEY ("cancelamento_autorizado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendas" ADD CONSTRAINT "vendas_loja_fk" FOREIGN KEY ("loja_id","empresa_id") REFERENCES "public"."lojas"("id","empresa_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendas_itens" ADD CONSTRAINT "vendas_itens_venda_id_vendas_id_fk" FOREIGN KEY ("venda_id") REFERENCES "public"."vendas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendas_itens" ADD CONSTRAINT "vendas_itens_variacao_id_variacoes_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendas_pagamentos" ADD CONSTRAINT "vendas_pagamentos_venda_id_vendas_id_fk" FOREIGN KEY ("venda_id") REFERENCES "public"."vendas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendas_pagamentos" ADD CONSTRAINT "vendas_pagamentos_forma_pagamento_id_formas_pagamento_id_fk" FOREIGN KEY ("forma_pagamento_id") REFERENCES "public"."formas_pagamento"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "autorizacoes_solicitante_idx" ON "autorizacoes" USING btree ("solicitante_id","criado_em");--> statement-breakpoint
CREATE UNIQUE INDEX "formas_pagamento_empresa_nome_uk" ON "formas_pagamento" USING btree ("empresa_id","nome_chave");--> statement-breakpoint
CREATE INDEX "vendas_loja_criado_idx" ON "vendas" USING btree ("loja_id","criado_em");--> statement-breakpoint
CREATE INDEX "vendas_vendedor_idx" ON "vendas" USING btree ("vendedor_id");--> statement-breakpoint
CREATE INDEX "vendas_itens_variacao_idx" ON "vendas_itens" USING btree ("variacao_id");--> statement-breakpoint
CREATE INDEX "vendas_pagamentos_venda_idx" ON "vendas_pagamentos" USING btree ("venda_id");--> statement-breakpoint
CREATE INDEX "vendas_pagamentos_forma_idx" ON "vendas_pagamentos" USING btree ("forma_pagamento_id");