-- Precisa existir antes da FK produtos_tipo_da_categoria_fk.
ALTER TABLE "categorias" ADD CONSTRAINT "categorias_id_pai_uk" UNIQUE("id","categoria_pai_id");--> statement-breakpoint
CREATE SEQUENCE "public"."codigo_interno_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "codigos_barras" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"produto_id" uuid NOT NULL,
	"variacao_id" uuid NOT NULL,
	"codigo" text NOT NULL,
	"tipo" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "codigos_barras_codigo_ck" CHECK (codigo ~ '^[0-9A-Z][0-9A-Z.-]{3,47}$'),
	CONSTRAINT "codigos_barras_tipo_ck" CHECK (tipo in ('FABRICANTE', 'INTERNO'))
);
--> statement-breakpoint
CREATE TABLE "compatibilidades" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"variacao_id" uuid NOT NULL,
	"modelo_aparelho_id" uuid,
	"conector_id" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "compatibilidades_alvo_ck" CHECK ((modelo_aparelho_id is null) <> (conector_id is null))
);
--> statement-breakpoint
CREATE TABLE "produtos" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"categoria_id" uuid NOT NULL,
	"tipo_id" uuid,
	"marca_id" uuid,
	"material_id" uuid,
	"nome" text NOT NULL,
	"nome_chave" text GENERATED ALWAYS AS (normalizar_texto("nome")) STORED,
	"descricao" text,
	"preco_venda" integer NOT NULL,
	"ncm" text,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "produtos_id_empresa_uk" UNIQUE("id","empresa_id"),
	CONSTRAINT "produtos_preco_ck" CHECK (preco_venda between 0 and 99999999),
	CONSTRAINT "produtos_ncm_ck" CHECK (ncm ~ '^[0-9]{8}$')
);
--> statement-breakpoint
CREATE TABLE "produtos_fornecedores" (
	"produto_id" uuid NOT NULL,
	"fornecedor_id" uuid NOT NULL,
	"principal" boolean DEFAULT false NOT NULL,
	"codigo_fornecedor" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "produtos_fornecedores_produto_id_fornecedor_id_pk" PRIMARY KEY("produto_id","fornecedor_id")
);
--> statement-breakpoint
CREATE TABLE "variacoes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"produto_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"cor_id" uuid,
	"complemento" text,
	"complemento_chave" text GENERATED ALWAYS AS (normalizar_texto(coalesce(complemento, ''))) STORED,
	"preco_venda" integer,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "variacoes_id_produto_empresa_uk" UNIQUE("id","produto_id","empresa_id"),
	CONSTRAINT "variacoes_sku_ck" CHECK (sku ~ '^[A-Z0-9][A-Z0-9._/-]{0,39}$'),
	CONSTRAINT "variacoes_preco_ck" CHECK (preco_venda between 0 and 99999999)
);
--> statement-breakpoint
ALTER TABLE "codigos_barras" ADD CONSTRAINT "codigos_barras_variacao_fk" FOREIGN KEY ("variacao_id","produto_id","empresa_id") REFERENCES "public"."variacoes"("id","produto_id","empresa_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compatibilidades" ADD CONSTRAINT "compatibilidades_variacao_id_variacoes_id_fk" FOREIGN KEY ("variacao_id") REFERENCES "public"."variacoes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compatibilidades" ADD CONSTRAINT "compatibilidades_modelo_aparelho_id_modelos_aparelho_id_fk" FOREIGN KEY ("modelo_aparelho_id") REFERENCES "public"."modelos_aparelho"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compatibilidades" ADD CONSTRAINT "compatibilidades_conector_id_conectores_id_fk" FOREIGN KEY ("conector_id") REFERENCES "public"."conectores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produtos" ADD CONSTRAINT "produtos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produtos" ADD CONSTRAINT "produtos_categoria_id_categorias_id_fk" FOREIGN KEY ("categoria_id") REFERENCES "public"."categorias"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produtos" ADD CONSTRAINT "produtos_marca_id_marcas_id_fk" FOREIGN KEY ("marca_id") REFERENCES "public"."marcas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produtos" ADD CONSTRAINT "produtos_material_id_materiais_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materiais"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produtos" ADD CONSTRAINT "produtos_tipo_da_categoria_fk" FOREIGN KEY ("tipo_id","categoria_id") REFERENCES "public"."categorias"("id","categoria_pai_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produtos_fornecedores" ADD CONSTRAINT "produtos_fornecedores_produto_id_produtos_id_fk" FOREIGN KEY ("produto_id") REFERENCES "public"."produtos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "produtos_fornecedores" ADD CONSTRAINT "produtos_fornecedores_fornecedor_id_fornecedores_id_fk" FOREIGN KEY ("fornecedor_id") REFERENCES "public"."fornecedores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variacoes" ADD CONSTRAINT "variacoes_cor_id_cores_id_fk" FOREIGN KEY ("cor_id") REFERENCES "public"."cores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variacoes" ADD CONSTRAINT "variacoes_produto_fk" FOREIGN KEY ("produto_id","empresa_id") REFERENCES "public"."produtos"("id","empresa_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "codigos_barras_variacao_codigo_uk" ON "codigos_barras" USING btree ("variacao_id","codigo");--> statement-breakpoint
CREATE INDEX "codigos_barras_empresa_codigo_idx" ON "codigos_barras" USING btree ("empresa_id","codigo");--> statement-breakpoint
CREATE UNIQUE INDEX "compatibilidades_variacao_modelo_uk" ON "compatibilidades" USING btree ("variacao_id","modelo_aparelho_id") WHERE modelo_aparelho_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "compatibilidades_variacao_conector_uk" ON "compatibilidades" USING btree ("variacao_id","conector_id") WHERE conector_id is not null;--> statement-breakpoint
CREATE INDEX "compatibilidades_modelo_idx" ON "compatibilidades" USING btree ("modelo_aparelho_id");--> statement-breakpoint
CREATE INDEX "compatibilidades_conector_idx" ON "compatibilidades" USING btree ("conector_id");--> statement-breakpoint
CREATE INDEX "produtos_empresa_nome_idx" ON "produtos" USING btree ("empresa_id","nome_chave");--> statement-breakpoint
CREATE INDEX "produtos_categoria_idx" ON "produtos" USING btree ("categoria_id");--> statement-breakpoint
CREATE INDEX "produtos_tipo_idx" ON "produtos" USING btree ("tipo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "produtos_fornecedores_principal_uk" ON "produtos_fornecedores" USING btree ("produto_id") WHERE principal;--> statement-breakpoint
CREATE INDEX "produtos_fornecedores_fornecedor_idx" ON "produtos_fornecedores" USING btree ("fornecedor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "variacoes_empresa_sku_uk" ON "variacoes" USING btree ("empresa_id","sku");--> statement-breakpoint
CREATE INDEX "variacoes_produto_idx" ON "variacoes" USING btree ("produto_id");--> statement-breakpoint
CREATE INDEX "variacoes_cor_idx" ON "variacoes" USING btree ("cor_id");
