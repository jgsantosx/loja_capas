import type {
  MotivoSaida,
  OrigemInventario,
  OrigemMovimentacao,
  StatusDocumento,
  StatusInventario,
  TipoMovimentacao,
} from '@loja/shared';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { atualizadoEm, chavePrimaria, criadoEm } from './colunas.js';
import { fornecedores } from './fornecedores.js';
import { lojas, usuarios } from './organizacao.js';
import { variacoes } from './produtos.js';

/*
 * Estoque (Fase 3). Regras E1–E7 e C1–C2 de docs/arquitetura.md.
 * Custos em centavos; custo médio com 4 casas decimais (é uma média).
 */

/** Custo em centavos com 4 casas (ex.: 1234.5678). Lido como texto para não perder precisão. */
const custo = () => numeric({ precision: 14, scale: 4 });

/**
 * Saldo de um SKU numa loja. Só o módulo de estoque altera esta tabela, sempre junto com uma
 * movimentação (regra E1). A conferência compara `quantidade` com a soma das movimentações.
 */
export const estoques = pgTable(
  'estoques',
  {
    empresaId: uuid().notNull(),
    lojaId: uuid().notNull(),
    variacaoId: uuid().notNull(),
    quantidade: integer().notNull().default(0),
    custoMedio: custo().notNull().default('0'),
    ultimoCusto: custo(),
    minimo: integer(),
    maximo: integer(),
    localizacao: text(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    primaryKey({ name: 'estoques_pk', columns: [t.lojaId, t.variacaoId] }),
    foreignKey({
      name: 'estoques_loja_fk',
      columns: [t.lojaId, t.empresaId],
      foreignColumns: [lojas.id, lojas.empresaId],
    }),
    foreignKey({
      name: 'estoques_variacao_fk',
      columns: [t.variacaoId, t.empresaId],
      foreignColumns: [variacoes.id, variacoes.empresaId],
    }),
    index('estoques_variacao_idx').on(t.variacaoId),
    check(
      'estoques_custo_ck',
      sql`custo_medio >= 0 and (ultimo_custo is null or ultimo_custo >= 0)`,
    ),
    check('estoques_minimo_ck', sql`minimo is null or minimo >= 0`),
    check('estoques_maximo_ck', sql`maximo is null or maximo >= coalesce(minimo, 0)`),
  ],
);

/**
 * Histórico de tudo o que mudou o saldo. Somente INSERT (trigger da migração 0007): uma correção
 * é um estorno ligado à original (`estorna_id`) ou um ajuste (regra E2).
 */
export const movimentacoes = pgTable(
  'movimentacoes',
  {
    id: chavePrimaria(),
    empresaId: uuid().notNull(),
    lojaId: uuid().notNull(),
    variacaoId: uuid().notNull(),
    tipo: text().$type<TipoMovimentacao>().notNull(),
    /** Positiva entra, negativa sai. */
    quantidade: integer().notNull(),
    /** Custo de uma unidade: o da entrada ou, nas saídas, o custo médio do momento (regra C2). */
    custoUnitario: custo().notNull(),
    saldoApos: integer().notNull(),
    custoMedioApos: custo().notNull(),
    origemTipo: text().$type<OrigemMovimentacao>().notNull(),
    origemId: uuid().notNull(),
    origemItemId: uuid(),
    estornaId: uuid().references((): AnyPgColumn => movimentacoes.id),
    /** Quem liberou o saldo negativo (regra E4). */
    autorizadoPor: uuid().references(() => usuarios.id),
    usuarioId: uuid()
      .notNull()
      .references(() => usuarios.id),
    ocorridoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'movimentacoes_estoque_fk',
      columns: [t.lojaId, t.variacaoId],
      foreignColumns: [estoques.lojaId, estoques.variacaoId],
    }),
    // Extrato: mais recentes primeiro (UUIDv7 é ordenado pelo tempo).
    index('movimentacoes_estoque_idx').on(t.lojaId, t.variacaoId, t.id),
    index('movimentacoes_origem_idx').on(t.origemTipo, t.origemId),
    // Uma movimentação só pode ser estornada uma vez.
    uniqueIndex('movimentacoes_estorna_uk').on(t.estornaId),
    check(
      'movimentacoes_tipo_ck',
      sql`tipo in ('ENTRADA', 'SAIDA', 'AJUSTE', 'ESTORNO', 'VENDA', 'DEVOLUCAO')`,
    ),
    check(
      'movimentacoes_origem_ck',
      sql`origem_tipo in ('ENTRADA', 'SAIDA', 'INVENTARIO', 'VENDA', 'DEVOLUCAO')`,
    ),
    check('movimentacoes_quantidade_ck', sql`quantidade <> 0`),
    check('movimentacoes_custo_ck', sql`custo_unitario >= 0 and custo_medio_apos >= 0`),
    check('movimentacoes_estorno_ck', sql`(tipo = 'ESTORNO') = (estorna_id is not null)`),
    // Saldo negativo só com autorização registrada (regra E4).
    check(
      'movimentacoes_negativo_ck',
      sql`quantidade > 0 or saldo_apos >= 0 or autorizado_por is not null`,
    ),
  ],
);

/** Numeração sequencial por loja e tipo de documento (Entrada 1, 2, 3…). */
export const sequenciasDocumentos = pgTable(
  'sequencias_documentos',
  {
    lojaId: uuid()
      .notNull()
      .references(() => lojas.id),
    tipo: text().notNull(),
    ultimo: integer().notNull(),
  },
  (t) => [primaryKey({ name: 'sequencias_documentos_pk', columns: [t.lojaId, t.tipo] })],
);

/** Colunas comuns de entradas e saídas. */
const documento = () => ({
  id: chavePrimaria(),
  empresaId: uuid().notNull(),
  lojaId: uuid().notNull(),
  numero: integer().notNull(),
  status: text().$type<StatusDocumento>().notNull().default('CONFIRMADA'),
  observacao: text(),
  criadoPor: uuid()
    .notNull()
    .references(() => usuarios.id),
  criadoEm: criadoEm(),
  canceladoPor: uuid().references(() => usuarios.id),
  canceladoEm: timestamp({ withTimezone: true }),
  motivoCancelamento: text(),
});

export const entradas = pgTable(
  'entradas',
  {
    ...documento(),
    fornecedorId: uuid().references(() => fornecedores.id),
    numeroNf: text(),
    /** Data da nota: informativa (regra E6). */
    dataDocumento: date(),
    /** Para o fluxo de compras futuro. */
    pedidoCompraId: uuid(),
  },
  (t) => [
    foreignKey({
      name: 'entradas_loja_fk',
      columns: [t.lojaId, t.empresaId],
      foreignColumns: [lojas.id, lojas.empresaId],
    }),
    unique('entradas_loja_numero_uk').on(t.lojaId, t.numero),
    index('entradas_loja_criado_idx').on(t.lojaId, t.criadoEm),
    index('entradas_fornecedor_idx').on(t.fornecedorId),
    check('entradas_status_ck', sql`status in ('CONFIRMADA', 'CANCELADA')`),
    check(
      'entradas_cancelamento_ck',
      sql`(status = 'CANCELADA') = (cancelado_por is not null and cancelado_em is not null and motivo_cancelamento is not null)`,
    ),
  ],
);

export const entradasItens = pgTable(
  'entradas_itens',
  {
    id: chavePrimaria(),
    entradaId: uuid()
      .notNull()
      .references(() => entradas.id),
    variacaoId: uuid()
      .notNull()
      .references(() => variacoes.id),
    quantidade: integer().notNull(),
    /** Centavos por unidade. */
    custoUnitario: integer().notNull(),
  },
  (t) => [
    unique('entradas_itens_variacao_uk').on(t.entradaId, t.variacaoId),
    index('entradas_itens_variacao_idx').on(t.variacaoId),
    check('entradas_itens_quantidade_ck', sql`quantidade > 0`),
    check('entradas_itens_custo_ck', sql`custo_unitario between 0 and 99999999`),
  ],
);

export const saidas = pgTable(
  'saidas',
  {
    ...documento(),
    motivo: text().$type<MotivoSaida>().notNull(),
    /** Obrigatório na devolução ao fornecedor. */
    fornecedorId: uuid().references(() => fornecedores.id),
  },
  (t) => [
    foreignKey({
      name: 'saidas_loja_fk',
      columns: [t.lojaId, t.empresaId],
      foreignColumns: [lojas.id, lojas.empresaId],
    }),
    unique('saidas_loja_numero_uk').on(t.lojaId, t.numero),
    index('saidas_loja_criado_idx').on(t.lojaId, t.criadoEm),
    check('saidas_status_ck', sql`status in ('CONFIRMADA', 'CANCELADA')`),
    check(
      'saidas_motivo_ck',
      sql`motivo in ('AVARIA', 'PERDA', 'USO_INTERNO', 'BRINDE', 'DEVOLUCAO_FORNECEDOR', 'OUTRO')`,
    ),
    check(
      'saidas_devolucao_ck',
      sql`motivo <> 'DEVOLUCAO_FORNECEDOR' or fornecedor_id is not null`,
    ),
    check(
      'saidas_cancelamento_ck',
      sql`(status = 'CANCELADA') = (cancelado_por is not null and cancelado_em is not null and motivo_cancelamento is not null)`,
    ),
  ],
);

/** O custo de cada item é o da movimentação gerada (custo médio do momento). */
export const saidasItens = pgTable(
  'saidas_itens',
  {
    id: chavePrimaria(),
    saidaId: uuid()
      .notNull()
      .references(() => saidas.id),
    variacaoId: uuid()
      .notNull()
      .references(() => variacoes.id),
    quantidade: integer().notNull(),
  },
  (t) => [
    unique('saidas_itens_variacao_uk').on(t.saidaId, t.variacaoId),
    index('saidas_itens_variacao_idx').on(t.variacaoId),
    check('saidas_itens_quantidade_ck', sql`quantidade > 0`),
  ],
);

/**
 * Contagem de estoque. Enquanto aberto, só guarda o contado; ao finalizar, cada item vira um
 * ajuste (contado − saldo do momento). Itens fora da contagem não mudam.
 */
export const inventarios = pgTable(
  'inventarios',
  {
    id: chavePrimaria(),
    empresaId: uuid().notNull(),
    lojaId: uuid().notNull(),
    numero: integer().notNull(),
    descricao: text(),
    origem: text().$type<OrigemInventario>().notNull().default('MANUAL'),
    status: text().$type<StatusInventario>().notNull().default('ABERTO'),
    criadoPor: uuid()
      .notNull()
      .references(() => usuarios.id),
    criadoEm: criadoEm(),
    finalizadoPor: uuid().references(() => usuarios.id),
    finalizadoEm: timestamp({ withTimezone: true }),
    canceladoPor: uuid().references(() => usuarios.id),
    canceladoEm: timestamp({ withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: 'inventarios_loja_fk',
      columns: [t.lojaId, t.empresaId],
      foreignColumns: [lojas.id, lojas.empresaId],
    }),
    unique('inventarios_loja_numero_uk').on(t.lojaId, t.numero),
    index('inventarios_loja_criado_idx').on(t.lojaId, t.criadoEm),
    check('inventarios_status_ck', sql`status in ('ABERTO', 'FINALIZADO', 'CANCELADO')`),
    check('inventarios_origem_ck', sql`origem in ('MANUAL', 'IMPORTACAO')`),
    check(
      'inventarios_finalizado_ck',
      sql`(status = 'FINALIZADO') = (finalizado_por is not null and finalizado_em is not null)`,
    ),
    check(
      'inventarios_cancelado_ck',
      sql`(status = 'CANCELADO') = (cancelado_por is not null and cancelado_em is not null)`,
    ),
  ],
);

export const inventariosItens = pgTable(
  'inventarios_itens',
  {
    inventarioId: uuid()
      .notNull()
      .references(() => inventarios.id),
    variacaoId: uuid()
      .notNull()
      .references(() => variacoes.id),
    quantidadeContada: integer().notNull(),
    /** Centavos por unidade, quando informado (carga inicial). */
    custoUnitario: integer(),
    /** Saldo no momento da finalização. */
    quantidadeSistema: integer(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    primaryKey({ name: 'inventarios_itens_pk', columns: [t.inventarioId, t.variacaoId] }),
    index('inventarios_itens_variacao_idx').on(t.variacaoId),
    check('inventarios_itens_quantidade_ck', sql`quantidade_contada >= 0`),
    check(
      'inventarios_itens_custo_ck',
      sql`custo_unitario is null or custo_unitario between 0 and 99999999`,
    ),
  ],
);
