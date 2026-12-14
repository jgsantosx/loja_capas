import type { ConteudoEtiqueta, FormatoEtiqueta } from '@loja/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { atualizadoEm, chaveDe, chavePrimaria, criadoEm } from './colunas.js';
import { empresas, lojas, usuarios } from './organizacao.js';
import { variacoes } from './produtos.js';

/*
 * Etiquetas (Fase 8). Regras ET1–ET6 de docs/arquitetura.md. Medidas em milímetros (uma casa),
 * preços em centavos. Impressões são gravadas uma vez e nunca alteradas (gatilho na migração
 * 0013).
 */

const milimetros = (precisao: number) => numeric({ precision: precisao, scale: 1, mode: 'number' });

export const modelosEtiqueta = pgTable(
  'modelos_etiqueta',
  {
    id: chavePrimaria(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id),
    nome: text().notNull(),
    nomeChave: chaveDe('nome'),
    formato: text().$type<FormatoEtiqueta>().notNull(),
    larguraMm: milimetros(4).notNull(),
    alturaMm: milimetros(4).notNull(),
    colunas: integer().notNull(),
    linhas: integer(),
    espacoHorizontalMm: milimetros(3).notNull(),
    espacoVerticalMm: milimetros(3).notNull(),
    margemSuperiorMm: milimetros(3).notNull(),
    margemEsquerdaMm: milimetros(3).notNull(),
    dpi: integer().notNull(),
    conteudo: jsonb().$type<ConteudoEtiqueta>().notNull(),
    padrao: boolean().notNull().default(false),
    ativo: boolean().notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('modelos_etiqueta_empresa_nome_uk').on(t.empresaId, t.nomeChave),
    // Um modelo padrão por empresa.
    uniqueIndex('modelos_etiqueta_empresa_padrao_uk')
      .on(t.empresaId)
      .where(sql`padrao`),
    unique('modelos_etiqueta_id_empresa_uk').on(t.id, t.empresaId),
    check('modelos_etiqueta_formato_ck', sql`formato in ('ROLO', 'FOLHA')`),
    check('modelos_etiqueta_dpi_ck', sql`dpi in (203, 300, 600)`),
    check(
      'modelos_etiqueta_medidas_ck',
      sql`largura_mm between 15 and 120 and altura_mm between 10 and 120
        and colunas between 1 and 8`,
    ),
    check(
      'modelos_etiqueta_linhas_ck',
      sql`(formato = 'ROLO' and linhas is null) or (formato = 'FOLHA' and linhas between 1 and 30)`,
    ),
    check('modelos_etiqueta_padrao_ativo_ck', sql`not padrao or ativo`),
  ],
);

export const impressoesEtiquetas = pgTable(
  'impressoes_etiquetas',
  {
    id: chavePrimaria(),
    empresaId: uuid().notNull(),
    lojaId: uuid().notNull(),
    modeloId: uuid().notNull(),
    totalEtiquetas: integer().notNull(),
    criadoPor: uuid()
      .notNull()
      .references(() => usuarios.id),
    criadoEm: criadoEm(),
  },
  (t) => [
    foreignKey({
      name: 'impressoes_etiquetas_loja_fk',
      columns: [t.lojaId, t.empresaId],
      foreignColumns: [lojas.id, lojas.empresaId],
    }),
    foreignKey({
      name: 'impressoes_etiquetas_modelo_fk',
      columns: [t.modeloId, t.empresaId],
      foreignColumns: [modelosEtiqueta.id, modelosEtiqueta.empresaId],
    }),
    index('impressoes_etiquetas_loja_idx').on(t.lojaId, t.criadoEm),
    check('impressoes_etiquetas_total_ck', sql`total_etiquetas > 0`),
  ],
);

export const impressoesEtiquetasItens = pgTable(
  'impressoes_etiquetas_itens',
  {
    id: chavePrimaria(),
    impressaoId: uuid()
      .notNull()
      .references(() => impressoesEtiquetas.id),
    variacaoId: uuid()
      .notNull()
      .references(() => variacoes.id),
    quantidade: integer().notNull(),
    /** Preço impresso (o de venda na hora). */
    preco: integer().notNull(),
    /** EAN-13 impresso nas barras, se houve. */
    codigoBarras: text(),
    criadoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('impressoes_etiquetas_itens_impressao_variacao_uk').on(t.impressaoId, t.variacaoId),
    index('impressoes_etiquetas_itens_variacao_idx').on(t.variacaoId, t.criadoEm),
    check('impressoes_etiquetas_itens_quantidade_ck', sql`quantidade > 0`),
    check('impressoes_etiquetas_itens_preco_ck', sql`preco >= 0`),
  ],
);
