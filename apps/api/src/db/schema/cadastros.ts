import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { atualizadoEm, chaveDe, chavePrimaria, criadoEm } from './colunas.js';
import { empresas } from './organizacao.js';

/**
 * Categorias em dois níveis (decisão 3): sem pai = categoria (Capinhas); com pai = tipo
 * (Anti Impacto). As regras de compatibilidade e cor ficam na categoria e valem para os tipos.
 */
export const categorias = pgTable(
  'categorias',
  {
    id: chavePrimaria(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id),
    categoriaPaiId: uuid().references((): AnyPgColumn => categorias.id),
    nome: text().notNull(),
    nomeChave: chaveDe('nome'),
    exigeCompatibilidade: boolean().notNull().default(false),
    usaCor: boolean().notNull().default(true),
    ativo: boolean().notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('categorias_raiz_nome_uk')
      .on(t.empresaId, t.nomeChave)
      .where(sql`categoria_pai_id is null`),
    uniqueIndex('categorias_tipo_nome_uk')
      .on(t.categoriaPaiId, t.nomeChave)
      .where(sql`categoria_pai_id is not null`),
    index('categorias_empresa_idx').on(t.empresaId),
    // Alvo da FK que garante que o tipo de um produto pertence à categoria dele.
    unique('categorias_id_pai_uk').on(t.id, t.categoriaPaiId),
    check('categorias_pai_ck', sql`categoria_pai_id is distinct from id`),
  ],
);

/**
 * Colunas das listas simples por empresa, com nome único sem diferenciar acento/maiúscula.
 * É uma função porque cada tabela precisa das próprias instâncias de coluna.
 */
const colunasLista = () => ({
  id: chavePrimaria(),
  empresaId: uuid()
    .notNull()
    .references(() => empresas.id),
  nome: text().notNull(),
  nomeChave: chaveDe('nome'),
  ativo: boolean().notNull().default(true),
  criadoEm: criadoEm(),
  atualizadoEm: atualizadoEm(),
});

/** Marca do ACESSÓRIO (não confundir com a marca do aparelho — regra K3). */
export const marcas = pgTable('marcas', colunasLista(), (t) => [
  uniqueIndex('marcas_empresa_nome_uk').on(t.empresaId, t.nomeChave),
]);

export const cores = pgTable(
  'cores',
  {
    ...colunasLista(),
    /** Cor aproximada para a interface (#RRGGBB); vazia para "Transparente". */
    hex: text(),
  },
  (t) => [
    uniqueIndex('cores_empresa_nome_uk').on(t.empresaId, t.nomeChave),
    check('cores_hex_ck', sql`hex ~ '^#[0-9A-F]{6}$'`),
  ],
);

export const materiais = pgTable('materiais', colunasLista(), (t) => [
  uniqueIndex('materiais_empresa_nome_uk').on(t.empresaId, t.nomeChave),
]);
