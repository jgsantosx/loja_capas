import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { atualizadoEm, chaveDe, chavePrimaria, criadoEm } from './colunas.js';
import { empresas } from './organizacao.js';

/*
 * Catálogo de aparelhos.
 * `empresa_id` vazio = item do catálogo padrão, igual para todas as empresas e mantido pelo
 * sistema (src/db/dados/catalogo-aparelhos.ts, sincronizado a cada migração). Esses itens têm
 * `codigo` estável. `empresa_id` preenchido = cadastro próprio da empresa.
 */

const padrao = sql`empresa_id is null`;
const daEmpresa = sql`empresa_id is not null`;

export const conectores = pgTable(
  'conectores',
  {
    id: chavePrimaria(),
    codigo: text().notNull(),
    nome: text().notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex('conectores_codigo_uk').on(t.codigo)],
);

export const marcasAparelho = pgTable(
  'marcas_aparelho',
  {
    id: chavePrimaria(),
    empresaId: uuid().references(() => empresas.id),
    codigo: text(),
    nome: text().notNull(),
    nomeChave: chaveDe('nome'),
    ativo: boolean().notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('marcas_aparelho_codigo_uk').on(t.codigo),
    uniqueIndex('marcas_aparelho_padrao_nome_uk').on(t.nomeChave).where(padrao),
    uniqueIndex('marcas_aparelho_empresa_nome_uk').on(t.empresaId, t.nomeChave).where(daEmpresa),
    check('marcas_aparelho_codigo_ck', sql`(empresa_id is null) = (codigo is not null)`),
  ],
);

export const modelosAparelho = pgTable(
  'modelos_aparelho',
  {
    id: chavePrimaria(),
    empresaId: uuid().references(() => empresas.id),
    codigo: text(),
    marcaAparelhoId: uuid()
      .notNull()
      .references(() => marcasAparelho.id),
    /** Conector de carga: liga cabos e carregadores ao modelo sem cadastro manual. */
    conectorId: uuid().references(() => conectores.id),
    nome: text().notNull(),
    nomeChave: chaveDe('nome'),
    ano: smallint(),
    ativo: boolean().notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('modelos_aparelho_codigo_uk').on(t.codigo),
    uniqueIndex('modelos_aparelho_padrao_nome_uk').on(t.marcaAparelhoId, t.nomeChave).where(padrao),
    uniqueIndex('modelos_aparelho_empresa_nome_uk')
      .on(t.empresaId, t.marcaAparelhoId, t.nomeChave)
      .where(daEmpresa),
    index('modelos_aparelho_marca_idx').on(t.marcaAparelhoId),
    check('modelos_aparelho_codigo_ck', sql`(empresa_id is null) = (codigo is not null)`),
    check('modelos_aparelho_ano_ck', sql`ano between 2000 and 2100`),
  ],
);

/** Nomes alternativos usados na busca ("S24U", "iPhone SE 2020"…). */
export const modelosApelidos = pgTable(
  'modelos_apelidos',
  {
    id: chavePrimaria(),
    modeloId: uuid()
      .notNull()
      .references(() => modelosAparelho.id, { onDelete: 'cascade' }),
    empresaId: uuid().references(() => empresas.id),
    apelido: text().notNull(),
    apelidoChave: chaveDe('apelido'),
    criadoEm: criadoEm(),
  },
  (t) => [
    uniqueIndex('modelos_apelidos_padrao_uk').on(t.modeloId, t.apelidoChave).where(padrao),
    uniqueIndex('modelos_apelidos_empresa_uk')
      .on(t.empresaId, t.modeloId, t.apelidoChave)
      .where(daEmpresa),
    index('modelos_apelidos_modelo_idx').on(t.modeloId),
  ],
);
