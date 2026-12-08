CREATE TABLE "conectores" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marcas_aparelho" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid,
	"codigo" text,
	"nome" text NOT NULL,
	"nome_chave" text GENERATED ALWAYS AS (normalizar_texto("nome")) STORED,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marcas_aparelho_codigo_ck" CHECK ((empresa_id is null) = (codigo is not null))
);
--> statement-breakpoint
CREATE TABLE "modelos_aparelho" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid,
	"codigo" text,
	"marca_aparelho_id" uuid NOT NULL,
	"conector_id" uuid,
	"nome" text NOT NULL,
	"nome_chave" text GENERATED ALWAYS AS (normalizar_texto("nome")) STORED,
	"ano" smallint,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "modelos_aparelho_codigo_ck" CHECK ((empresa_id is null) = (codigo is not null)),
	CONSTRAINT "modelos_aparelho_ano_ck" CHECK (ano between 2000 and 2100)
);
--> statement-breakpoint
CREATE TABLE "modelos_apelidos" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"modelo_id" uuid NOT NULL,
	"empresa_id" uuid,
	"apelido" text NOT NULL,
	"apelido_chave" text GENERATED ALWAYS AS (normalizar_texto("apelido")) STORED,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categorias" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"categoria_pai_id" uuid,
	"nome" text NOT NULL,
	"nome_chave" text GENERATED ALWAYS AS (normalizar_texto("nome")) STORED,
	"exige_compatibilidade" boolean DEFAULT false NOT NULL,
	"usa_cor" boolean DEFAULT true NOT NULL,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categorias_pai_ck" CHECK (categoria_pai_id is distinct from id)
);
--> statement-breakpoint
CREATE TABLE "cores" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"nome_chave" text GENERATED ALWAYS AS (normalizar_texto("nome")) STORED,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"hex" text,
	CONSTRAINT "cores_hex_ck" CHECK (hex ~ '^#[0-9A-F]{6}$')
);
--> statement-breakpoint
CREATE TABLE "marcas" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"nome_chave" text GENERATED ALWAYS AS (normalizar_texto("nome")) STORED,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "materiais" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"nome" text NOT NULL,
	"nome_chave" text GENERATED ALWAYS AS (normalizar_texto("nome")) STORED,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fornecedores" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"empresa_id" uuid NOT NULL,
	"razao_social" text NOT NULL,
	"nome_fantasia" text,
	"documento" text,
	"telefone" text,
	"whatsapp" text,
	"email" text,
	"cep" text,
	"logradouro" text,
	"numero" text,
	"complemento" text,
	"bairro" text,
	"cidade" text,
	"uf" text,
	"observacoes" text,
	"ativo" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fornecedores_documento_ck" CHECK (documento ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$'),
	CONSTRAINT "fornecedores_uf_ck" CHECK (uf ~ '^[A-Z]{2}$')
);
--> statement-breakpoint
ALTER TABLE "marcas_aparelho" ADD CONSTRAINT "marcas_aparelho_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelos_aparelho" ADD CONSTRAINT "modelos_aparelho_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelos_aparelho" ADD CONSTRAINT "modelos_aparelho_marca_aparelho_id_marcas_aparelho_id_fk" FOREIGN KEY ("marca_aparelho_id") REFERENCES "public"."marcas_aparelho"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelos_aparelho" ADD CONSTRAINT "modelos_aparelho_conector_id_conectores_id_fk" FOREIGN KEY ("conector_id") REFERENCES "public"."conectores"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelos_apelidos" ADD CONSTRAINT "modelos_apelidos_modelo_id_modelos_aparelho_id_fk" FOREIGN KEY ("modelo_id") REFERENCES "public"."modelos_aparelho"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modelos_apelidos" ADD CONSTRAINT "modelos_apelidos_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categorias" ADD CONSTRAINT "categorias_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categorias" ADD CONSTRAINT "categorias_categoria_pai_id_categorias_id_fk" FOREIGN KEY ("categoria_pai_id") REFERENCES "public"."categorias"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cores" ADD CONSTRAINT "cores_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marcas" ADD CONSTRAINT "marcas_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "materiais" ADD CONSTRAINT "materiais_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fornecedores" ADD CONSTRAINT "fornecedores_empresa_id_empresas_id_fk" FOREIGN KEY ("empresa_id") REFERENCES "public"."empresas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "conectores_codigo_uk" ON "conectores" USING btree ("codigo");--> statement-breakpoint
CREATE UNIQUE INDEX "marcas_aparelho_codigo_uk" ON "marcas_aparelho" USING btree ("codigo");--> statement-breakpoint
CREATE UNIQUE INDEX "marcas_aparelho_padrao_nome_uk" ON "marcas_aparelho" USING btree ("nome_chave") WHERE empresa_id is null;--> statement-breakpoint
CREATE UNIQUE INDEX "marcas_aparelho_empresa_nome_uk" ON "marcas_aparelho" USING btree ("empresa_id","nome_chave") WHERE empresa_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "modelos_aparelho_codigo_uk" ON "modelos_aparelho" USING btree ("codigo");--> statement-breakpoint
CREATE UNIQUE INDEX "modelos_aparelho_padrao_nome_uk" ON "modelos_aparelho" USING btree ("marca_aparelho_id","nome_chave") WHERE empresa_id is null;--> statement-breakpoint
CREATE UNIQUE INDEX "modelos_aparelho_empresa_nome_uk" ON "modelos_aparelho" USING btree ("empresa_id","marca_aparelho_id","nome_chave") WHERE empresa_id is not null;--> statement-breakpoint
CREATE INDEX "modelos_aparelho_marca_idx" ON "modelos_aparelho" USING btree ("marca_aparelho_id");--> statement-breakpoint
CREATE UNIQUE INDEX "modelos_apelidos_padrao_uk" ON "modelos_apelidos" USING btree ("modelo_id","apelido_chave") WHERE empresa_id is null;--> statement-breakpoint
CREATE UNIQUE INDEX "modelos_apelidos_empresa_uk" ON "modelos_apelidos" USING btree ("empresa_id","modelo_id","apelido_chave") WHERE empresa_id is not null;--> statement-breakpoint
CREATE INDEX "modelos_apelidos_modelo_idx" ON "modelos_apelidos" USING btree ("modelo_id");--> statement-breakpoint
CREATE UNIQUE INDEX "categorias_raiz_nome_uk" ON "categorias" USING btree ("empresa_id","nome_chave") WHERE categoria_pai_id is null;--> statement-breakpoint
CREATE UNIQUE INDEX "categorias_tipo_nome_uk" ON "categorias" USING btree ("categoria_pai_id","nome_chave") WHERE categoria_pai_id is not null;--> statement-breakpoint
CREATE INDEX "categorias_empresa_idx" ON "categorias" USING btree ("empresa_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cores_empresa_nome_uk" ON "cores" USING btree ("empresa_id","nome_chave");--> statement-breakpoint
CREATE UNIQUE INDEX "marcas_empresa_nome_uk" ON "marcas" USING btree ("empresa_id","nome_chave");--> statement-breakpoint
CREATE UNIQUE INDEX "materiais_empresa_nome_uk" ON "materiais" USING btree ("empresa_id","nome_chave");--> statement-breakpoint
CREATE UNIQUE INDEX "fornecedores_empresa_documento_uk" ON "fornecedores" USING btree ("empresa_id","documento") WHERE documento is not null;--> statement-breakpoint
CREATE INDEX "fornecedores_empresa_idx" ON "fornecedores" USING btree ("empresa_id");