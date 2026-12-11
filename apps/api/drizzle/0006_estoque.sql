CREATE TABLE "entradas" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"loja_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"status" text DEFAULT 'CONFIRMADA' NOT NULL,
	"observacao" text,
	"criado_por" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelado_por" uuid,
	"cancelado_em" timestamp with time zone,
	"motivo_cancelamento" text,
	"fornecedor_id" uuid,
	"numero_nf" text,
	"data_documento" date,
	"pedido_compra_id" uuid,
	CONSTRAINT "entradas_loja_numero_uk" UNIQUE("loja_id","numero"),
	CONSTRAINT "entradas_status_ck" CHECK (status in ('CONFIRMADA', 'CANCELADA')),
	CONSTRAINT "entradas_cancelamento_ck" CHECK ((status = 'CANCELADA') = (cancelado_por is not null and cancelado_em is not null and motivo_cancelamento is not null))
);
--> statement-breakpoint
CREATE TABLE "entradas_itens" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"entrada_id" uuid NOT NULL,
	"variacao_id" uuid NOT NULL,
	"quantidade" integer NOT NULL,
	"custo_unitario" integer NOT NULL,
	CONSTRAINT "entradas_itens_variacao_uk" UNIQUE("entrada_id","variacao_id"),
	CONSTRAINT "entradas_itens_quantidade_ck" CHECK (quantidade > 0),
	CONSTRAINT "entradas_itens_custo_ck" CHECK (custo_unitario between 0 and 99999999)
);
--> statement-breakpoint
CREATE TABLE "estoques" (
	"empresa_id" uuid NOT NULL,
	"loja_id" uuid NOT NULL,
	"variacao_id" uuid NOT NULL,
	"quantidade" integer DEFAULT 0 NOT NULL,
	"custo_medio" numeric(14, 4) DEFAULT '0' NOT NULL,
	"ultimo_custo" numeric(14, 4),
	"minimo" integer,
	"maximo" integer,
	"localizacao" text,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "estoques_pk" PRIMARY KEY("loja_id","variacao_id"),
	CONSTRAINT "estoques_custo_ck" CHECK (custo_medio >= 0 and (ultimo_custo is null or ultimo_custo >= 0)),
	CONSTRAINT "estoques_minimo_ck" CHECK (minimo is null or minimo >= 0),
	CONSTRAINT "estoques_maximo_ck" CHECK (maximo is null or maximo >= coalesce(minimo, 0))
);
--> statement-breakpoint
CREATE TABLE "inventarios" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"loja_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"descricao" text,
	"origem" text DEFAULT 'MANUAL' NOT NULL,
	"status" text DEFAULT 'ABERTO' NOT NULL,
	"criado_por" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"finalizado_por" uuid,
	"finalizado_em" timestamp with time zone,
	"cancelado_por" uuid,
	"cancelado_em" timestamp with time zone,
	CONSTRAINT "inventarios_loja_numero_uk" UNIQUE("loja_id","numero"),
	CONSTRAINT "inventarios_status_ck" CHECK (status in ('ABERTO', 'FINALIZADO', 'CANCELADO')),
	CONSTRAINT "inventarios_origem_ck" CHECK (origem in ('MANUAL', 'IMPORTACAO')),
	CONSTRAINT "inventarios_finalizado_ck" CHECK ((status = 'FINALIZADO') = (finalizado_por is not null and finalizado_em is not null)),
	CONSTRAINT "inventarios_cancelado_ck" CHECK ((status = 'CANCELADO') = (cancelado_por is not null and cancelado_em is not null))
);
--> statement-breakpoint
CREATE TABLE "inventarios_itens" (
	"inventario_id" uuid NOT NULL,
	"variacao_id" uuid NOT NULL,
	"quantidade_contada" integer NOT NULL,
	"custo_unitario" integer,
	"quantidade_sistema" integer,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventarios_itens_pk" PRIMARY KEY("inventario_id","variacao_id"),
	CONSTRAINT "inventarios_itens_quantidade_ck" CHECK (quantidade_contada >= 0),
	CONSTRAINT "inventarios_itens_custo_ck" CHECK (custo_unitario is null or custo_unitario between 0 and 99999999)
);
--> statement-breakpoint
CREATE TABLE "movimentacoes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"loja_id" uuid NOT NULL,
	"variacao_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"quantidade" integer NOT NULL,
	"custo_unitario" numeric(14, 4) NOT NULL,
	"saldo_apos" integer NOT NULL,
	"custo_medio_apos" numeric(14, 4) NOT NULL,
	"origem_tipo" text NOT NULL,
	"origem_id" uuid NOT NULL,
	"origem_item_id" uuid,
	"estorna_id" uuid,
	"autorizado_por" uuid,
	"usuario_id" uuid NOT NULL,
	"ocorrido_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "movimentacoes_tipo_ck" CHECK (tipo in ('ENTRADA', 'SAIDA', 'AJUSTE', 'ESTORNO', 'VENDA')),
	CONSTRAINT "movimentacoes_origem_ck" CHECK (origem_tipo in ('ENTRADA', 'SAIDA', 'INVENTARIO', 'VENDA')),
	CONSTRAINT "movimentacoes_quantidade_ck" CHECK (quantidade <> 0),
	CONSTRAINT "movimentacoes_custo_ck" CHECK (custo_unitario >= 0 and custo_medio_apos >= 0),
	CONSTRAINT "movimentacoes_estorno_ck" CHECK ((tipo = 'ESTORNO') = (estorna_id is not null)),
	CONSTRAINT "movimentacoes_negativo_ck" CHECK (quantidade > 0 or saldo_apos >= 0 or autorizado_por is not null)
);
--> statement-breakpoint
CREATE TABLE "saidas" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"loja_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"status" text DEFAULT 'CONFIRMADA' NOT NULL,
	"observacao" text,
	"criado_por" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelado_por" uuid,
	"cancelado_em" timestamp with time zone,
	"motivo_cancelamento" text,
	"motivo" text NOT NULL,
	"fornecedor_id" uuid,
	CONSTRAINT "saidas_loja_numero_uk" UNIQUE("loja_id","numero"),
	CONSTRAINT "saidas_status_ck" CHECK (status in ('CONFIRMADA', 'CANCELADA')),
	CONSTRAINT "saidas_motivo_ck" CHECK (motivo in ('AVARIA', 'PERDA', 'USO_INTERNO', 'BRINDE', 'DEVOLUCAO_FORNECEDOR', 'OUTRO')),
	CONSTRAINT "saidas_devolucao_ck" CHECK (motivo <> 'DEVOLUCAO_FORNECEDOR' or fornecedor_id is not null),
	CONSTRAINT "saidas_cancelamento_ck" CHECK ((status = 'CANCELADA') = (cancelado_por is not null and cancelado_em is not null and motivo_cancelamento is not null))
);
--> statement-breakpoint
CREATE TABLE "saidas_itens" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"saida_id" uuid NOT NULL,
	"variacao_id" uuid NOT NULL,
	"quantidade" integer NOT NULL,
	CONSTRAINT "saidas_itens_variacao_uk" UNIQUE("saida_id","variacao_id"),
	CONSTRAINT "saidas_itens_quantidade_ck" CHECK (quantidade > 0)
);
--> statement-breakpoint
CREATE TABLE "sequencias_documentos" (
	"loja_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"ultimo" integer NOT NULL,
	CONSTRAINT "sequencias_documentos_pk" PRIMARY KEY("loja_id","tipo")
);
--> statement-breakpoint
-- Alvos das chaves compostas (loja/variação + empresa): precisam existir antes das FKs.
ALTER TABLE "lojas" ADD CONSTRAINT "lojas_id_empresa_uk" UNIQUE("id","empresa_id");--> statement-breakpoint
ALTER TABLE "variacoes" ADD CONSTRAINT "variacoes_id_empresa_uk" UNIQUE("id","empresa_id");--> statement-breakpoint
ALTER TABLE "entradas" ADD CONSTRAINT "entradas_criado_por_usuarios_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entradas" ADD CONSTRAINT "entradas_cancelado_por_usuarios_id_fk" FOREIGN KEY ("cancelado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entradas" ADD CONSTRAINT "entradas_fornecedor_id_fornecedores_id_fk" FOREIGN KEY ("fornecedor_id") REFERENCES "public"."fornecedores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entradas" ADD CONSTRAINT "entradas_loja_fk" FOREIGN KEY ("loja_id","empresa_id") REFERENCES "public"."lojas"("id","empresa_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entradas_itens" ADD CONSTRAINT "entradas_itens_entrada_id_entradas_id_fk" FOREIGN KEY ("entrada_id") REFERENCES "public"."entradas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entradas_itens" ADD CONSTRAINT "entradas_itens_variacao_id_variacoes_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estoques" ADD CONSTRAINT "estoques_loja_fk" FOREIGN KEY ("loja_id","empresa_id") REFERENCES "public"."lojas"("id","empresa_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estoques" ADD CONSTRAINT "estoques_variacao_fk" FOREIGN KEY ("variacao_id","empresa_id") REFERENCES "public"."variacoes"("id","empresa_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventarios" ADD CONSTRAINT "inventarios_criado_por_usuarios_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventarios" ADD CONSTRAINT "inventarios_finalizado_por_usuarios_id_fk" FOREIGN KEY ("finalizado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventarios" ADD CONSTRAINT "inventarios_cancelado_por_usuarios_id_fk" FOREIGN KEY ("cancelado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventarios" ADD CONSTRAINT "inventarios_loja_fk" FOREIGN KEY ("loja_id","empresa_id") REFERENCES "public"."lojas"("id","empresa_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventarios_itens" ADD CONSTRAINT "inventarios_itens_inventario_id_inventarios_id_fk" FOREIGN KEY ("inventario_id") REFERENCES "public"."inventarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventarios_itens" ADD CONSTRAINT "inventarios_itens_variacao_id_variacoes_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimentacoes" ADD CONSTRAINT "movimentacoes_estorna_id_movimentacoes_id_fk" FOREIGN KEY ("estorna_id") REFERENCES "public"."movimentacoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimentacoes" ADD CONSTRAINT "movimentacoes_autorizado_por_usuarios_id_fk" FOREIGN KEY ("autorizado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimentacoes" ADD CONSTRAINT "movimentacoes_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "movimentacoes" ADD CONSTRAINT "movimentacoes_estoque_fk" FOREIGN KEY ("loja_id","variacao_id") REFERENCES "public"."estoques"("loja_id","variacao_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saidas" ADD CONSTRAINT "saidas_criado_por_usuarios_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saidas" ADD CONSTRAINT "saidas_cancelado_por_usuarios_id_fk" FOREIGN KEY ("cancelado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saidas" ADD CONSTRAINT "saidas_fornecedor_id_fornecedores_id_fk" FOREIGN KEY ("fornecedor_id") REFERENCES "public"."fornecedores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saidas" ADD CONSTRAINT "saidas_loja_fk" FOREIGN KEY ("loja_id","empresa_id") REFERENCES "public"."lojas"("id","empresa_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saidas_itens" ADD CONSTRAINT "saidas_itens_saida_id_saidas_id_fk" FOREIGN KEY ("saida_id") REFERENCES "public"."saidas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saidas_itens" ADD CONSTRAINT "saidas_itens_variacao_id_variacoes_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sequencias_documentos" ADD CONSTRAINT "sequencias_documentos_loja_id_lojas_id_fk" FOREIGN KEY ("loja_id") REFERENCES "public"."lojas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entradas_loja_criado_idx" ON "entradas" USING btree ("loja_id","criado_em");--> statement-breakpoint
CREATE INDEX "entradas_fornecedor_idx" ON "entradas" USING btree ("fornecedor_id");--> statement-breakpoint
CREATE INDEX "entradas_itens_variacao_idx" ON "entradas_itens" USING btree ("variacao_id");--> statement-breakpoint
CREATE INDEX "estoques_variacao_idx" ON "estoques" USING btree ("variacao_id");--> statement-breakpoint
CREATE INDEX "inventarios_loja_criado_idx" ON "inventarios" USING btree ("loja_id","criado_em");--> statement-breakpoint
CREATE INDEX "inventarios_itens_variacao_idx" ON "inventarios_itens" USING btree ("variacao_id");--> statement-breakpoint
CREATE INDEX "movimentacoes_estoque_idx" ON "movimentacoes" USING btree ("loja_id","variacao_id","id");--> statement-breakpoint
CREATE INDEX "movimentacoes_origem_idx" ON "movimentacoes" USING btree ("origem_tipo","origem_id");--> statement-breakpoint
CREATE UNIQUE INDEX "movimentacoes_estorna_uk" ON "movimentacoes" USING btree ("estorna_id");--> statement-breakpoint
CREATE INDEX "saidas_loja_criado_idx" ON "saidas" USING btree ("loja_id","criado_em");--> statement-breakpoint
CREATE INDEX "saidas_itens_variacao_idx" ON "saidas_itens" USING btree ("variacao_id");
