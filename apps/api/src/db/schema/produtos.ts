import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { conectores, modelosAparelho } from './aparelhos.js';
import { categorias, cores, marcas, materiais } from './cadastros.js';
import { atualizadoEm, chaveDe, chavePrimaria, criadoEm } from './colunas.js';
import { fornecedores } from './fornecedores.js';
import { empresas } from './organizacao.js';

/*
 * Produto (a linha) → Variações/SKU (decisão 2). Preços em centavos.
 * Nada aqui é excluído (regra K4): produtos e variações são inativados.
 */

export const produtos = pgTable(
  'produtos',
  {
    id: chavePrimaria(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id),
    /** Sempre a categoria raiz (Capinhas). */
    categoriaId: uuid()
      .notNull()
      .references(() => categorias.id),
    /** Tipo dentro da categoria (Anti Impacto), opcional. */
    tipoId: uuid(),
    /** Marca do ACESSÓRIO (regra K3). */
    marcaId: uuid().references(() => marcas.id),
    materialId: uuid().references(() => materiais.id),
    nome: text().notNull(),
    nomeChave: chaveDe('nome'),
    descricao: text(),
    /** Preço padrão das variações (centavos). */
    precoVenda: integer().notNull(),
    ncm: text(),
    ativo: boolean().notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    unique('produtos_id_empresa_uk').on(t.id, t.empresaId),
    // O tipo precisa ser filho da categoria do produto.
    foreignKey({
      name: 'produtos_tipo_da_categoria_fk',
      columns: [t.tipoId, t.categoriaId],
      foreignColumns: [categorias.id, categorias.categoriaPaiId],
    }),
    index('produtos_empresa_nome_idx').on(t.empresaId, t.nomeChave),
    index('produtos_categoria_idx').on(t.categoriaId),
    index('produtos_tipo_idx').on(t.tipoId),
    check('produtos_preco_ck', sql`preco_venda between 0 and 99999999`),
    check('produtos_ncm_ck', sql`ncm ~ '^[0-9]{8}$'`),
  ],
);

export const variacoes = pgTable(
  'variacoes',
  {
    id: chavePrimaria(),
    empresaId: uuid().notNull(),
    produtoId: uuid().notNull(),
    /** Sempre em maiúsculas; único na empresa (regra K1). */
    sku: text().notNull(),
    corId: uuid().references(() => cores.id),
    complemento: text(),
    complementoChave: text().generatedAlwaysAs(sql`normalizar_texto(coalesce(complemento, ''))`),
    /** Vazio = usa o preço do produto. */
    precoVenda: integer(),
    ativo: boolean().notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    foreignKey({
      name: 'variacoes_produto_fk',
      columns: [t.produtoId, t.empresaId],
      foreignColumns: [produtos.id, produtos.empresaId],
    }),
    uniqueIndex('variacoes_empresa_sku_uk').on(t.empresaId, t.sku),
    unique('variacoes_id_produto_empresa_uk').on(t.id, t.produtoId, t.empresaId),
    unique('variacoes_id_empresa_uk').on(t.id, t.empresaId),
    index('variacoes_produto_idx').on(t.produtoId),
    index('variacoes_cor_idx').on(t.corId),
    check('variacoes_sku_ck', sql`sku ~ '^[A-Z0-9][A-Z0-9._/-]{0,39}$'`),
    check('variacoes_preco_ck', sql`preco_venda between 0 and 99999999`),
  ],
);

/**
 * Vários códigos por SKU. Um código pode se repetir entre variações do MESMO produto (fabricante
 * que usa um código para a linha toda), nunca entre produtos diferentes — restrição de exclusão
 * criada na migração 0005 (precisa de btree_gist, que o Drizzle não descreve).
 */
export const codigosBarras = pgTable(
  'codigos_barras',
  {
    id: chavePrimaria(),
    empresaId: uuid().notNull(),
    produtoId: uuid().notNull(),
    variacaoId: uuid().notNull(),
    codigo: text().notNull(),
    tipo: text({ enum: ['FABRICANTE', 'INTERNO'] }).notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [
    foreignKey({
      name: 'codigos_barras_variacao_fk',
      columns: [t.variacaoId, t.produtoId, t.empresaId],
      foreignColumns: [variacoes.id, variacoes.produtoId, variacoes.empresaId],
    }),
    uniqueIndex('codigos_barras_variacao_codigo_uk').on(t.variacaoId, t.codigo),
    index('codigos_barras_empresa_codigo_idx').on(t.empresaId, t.codigo),
    check('codigos_barras_codigo_ck', sql`codigo ~ '^[0-9A-Z][0-9A-Z.-]{3,47}$'`),
    check('codigos_barras_tipo_ck', sql`tipo in ('FABRICANTE', 'INTERNO')`),
  ],
);

/** Sequência dos códigos internos (EAN-13 "20…"). Única no sistema, logo única por empresa. */
export const codigoInternoSeq = pgSequence('codigo_interno_seq', { startWith: 1 });

/** Cada linha: um modelo de aparelho OU um conector (cabos e carregadores). */
export const compatibilidades = pgTable(
  'compatibilidades',
  {
    id: chavePrimaria(),
    variacaoId: uuid()
      .notNull()
      .references(() => variacoes.id),
    modeloAparelhoId: uuid().references(() => modelosAparelho.id),
    conectorId: uuid().references(() => conectores.id),
    criadoEm: criadoEm(),
  },
  (t) => [
    check('compatibilidades_alvo_ck', sql`(modelo_aparelho_id is null) <> (conector_id is null)`),
    uniqueIndex('compatibilidades_variacao_modelo_uk')
      .on(t.variacaoId, t.modeloAparelhoId)
      .where(sql`modelo_aparelho_id is not null`),
    uniqueIndex('compatibilidades_variacao_conector_uk')
      .on(t.variacaoId, t.conectorId)
      .where(sql`conector_id is not null`),
    index('compatibilidades_modelo_idx').on(t.modeloAparelhoId),
    index('compatibilidades_conector_idx').on(t.conectorId),
  ],
);

export const produtosFornecedores = pgTable(
  'produtos_fornecedores',
  {
    produtoId: uuid()
      .notNull()
      .references(() => produtos.id),
    fornecedorId: uuid()
      .notNull()
      .references(() => fornecedores.id),
    principal: boolean().notNull().default(false),
    codigoFornecedor: text(),
    criadoEm: criadoEm(),
  },
  (t) => [
    primaryKey({ columns: [t.produtoId, t.fornecedorId] }),
    uniqueIndex('produtos_fornecedores_principal_uk')
      .on(t.produtoId)
      .where(sql`principal`),
    index('produtos_fornecedores_fornecedor_idx').on(t.fornecedorId),
  ],
);
