CREATE TABLE "impressoes_etiquetas" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"loja_id" uuid NOT NULL,
	"modelo_id" uuid NOT NULL,
	"total_etiquetas" integer NOT NULL,
	"criado_por" uuid NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "impressoes_etiquetas_total_ck" CHECK (total_etiquetas > 0)
);
--> statement-breakpoint
CREATE TABLE "impressoes_etiquetas_itens" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"impressao_id" uuid NOT NULL,
	"variacao_id" uuid NOT NULL,
	"quantidade" integer NOT NULL,
	"preco" integer NOT NULL,
	"codigo_barras" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "impressoes_etiquetas_itens_quantidade_ck" CHECK (quantidade > 0),
	CONSTRAINT "impressoes_etiquetas_itens_preco_ck" CHECK (preco >= 0)
);
--> statement-breakpoint
CREATE TABLE "modelos_etiqueta" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"nome_chave" text GENERATED ALWAYS AS (normalizar_texto("nome")) STORED,
	"formato" text NOT NULL,
	"largura_mm" numeric(4, 1) NOT NULL,
	"altura_mm" numeric(4, 1) NOT NULL,
	"colunas" integer NOT NULL,
	"linhas" integer,
	"espaco_horizontal_mm" numeric(3, 1) NOT NULL,
	"espaco_vertical_mm" numeric(3, 1) NOT NULL,
	"margem_superior_mm" numeric(3, 1) NOT NULL,
	"margem_esquerda_mm" numeric(3, 1) NOT NULL,
	"dpi" integer NOT NULL,
	"conteudo" jsonb NOT NULL,
	"padrao" boolean DEFAULT false NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "modelos_etiqueta_id_empresa_uk" UNIQUE("id","empresa_id"),
	CONSTRAINT "modelos_etiqueta_formato_ck" CHECK (formato in ('ROLO', 'FOLHA')),
	CONSTRAINT "modelos_etiqueta_dpi_ck" CHECK (dpi in (203, 300, 600)),
	CONSTRAINT "modelos_etiqueta_medidas_ck" CHECK (largura_mm between 15 and 120 and altura_mm between 10 and 120
        and colunas between 1 and 8),
	CONSTRAINT "modelos_etiqueta_linhas_ck" CHECK ((formato = 'ROLO' and linhas is null) or (formato = 'FOLHA' and linhas between 1 and 30)),
	CONSTRAINT "modelos_etiqueta_padrao_ativo_ck" CHECK (not padrao or ativo)
);
--> statement-breakpoint
ALTER TABLE "impressoes_etiquetas" ADD CONSTRAINT "impressoes_etiquetas_criado_por_usuarios_id_fk" FOREIGN KEY ("criado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "impressoes_etiquetas" ADD CONSTRAINT "impressoes_etiquetas_loja_fk" FOREIGN KEY ("loja_id","empresa_id") REFERENCES "public"."lojas"("id","empresa_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "impressoes_etiquetas" ADD CONSTRAINT "impressoes_etiquetas_modelo_fk" FOREIGN KEY ("modelo_id","empresa_id") REFERENCES "public"."modelos_etiqueta"("id","empresa_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "impressoes_etiquetas_itens" ADD CONSTRAINT "impressoes_etiquetas_itens_impressao_id_impressoes_etiquetas_id_fk" FOREIGN KEY ("impressao_id") REFERENCES "public"."impressoes_etiquetas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "impressoes_etiquetas_itens" ADD CONSTRAINT "impressoes_etiquetas_itens_variacao_id_variacoes_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelos_etiqueta" ADD CONSTRAINT "modelos_etiqueta_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "impressoes_etiquetas_loja_idx" ON "impressoes_etiquetas" USING btree ("loja_id","criado_em");--> statement-breakpoint
CREATE UNIQUE INDEX "impressoes_etiquetas_itens_impressao_variacao_uk" ON "impressoes_etiquetas_itens" USING btree ("impressao_id","variacao_id");--> statement-breakpoint
CREATE INDEX "impressoes_etiquetas_itens_variacao_idx" ON "impressoes_etiquetas_itens" USING btree ("variacao_id","criado_em");--> statement-breakpoint
CREATE UNIQUE INDEX "modelos_etiqueta_empresa_nome_uk" ON "modelos_etiqueta" USING btree ("empresa_id","nome_chave");--> statement-breakpoint
CREATE UNIQUE INDEX "modelos_etiqueta_empresa_padrao_uk" ON "modelos_etiqueta" USING btree ("empresa_id") WHERE padrao;