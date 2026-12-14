import type {
  AcaoAutorizacao,
  DestinoDevolucao,
  StatusDocumento,
  StatusVenda,
  TipoPagamento,
} from '@loja/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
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
 * Vendas (Fase 4). Regras V1–V7 de docs/arquitetura.md. Valores em centavos.
 * Itens e pagamentos são gravados uma vez e nunca alterados (gatilho na migração 0009).
 */

export const formasPagamento = pgTable(
  'formas_pagamento',
  {
    id: chavePrimaria(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id),
    nome: text().notNull(),
    nomeChave: chaveDe('nome'),
    tipo: text().$type<TipoPagamento>().notNull(),
    ativo: boolean().notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('formas_pagamento_empresa_nome_uk').on(t.empresaId, t.nomeChave),
    check(
      'formas_pagamento_tipo_ck',
      sql`tipo in ('DINHEIRO', 'PIX', 'DEBITO', 'CREDITO', 'OUTROS')`,
    ),
  ],
);

/** Venda finalizada. `criado_em` é o momento da finalização (a venda nasce finalizada). */
export const vendas = pgTable(
  'vendas',
  {
    id: chavePrimaria(),
    empresaId: uuid().notNull(),
    lojaId: uuid().notNull(),
    numero: integer().notNull(),
    status: text().$type<StatusVenda>().notNull().default('FINALIZADA'),
    vendedorId: uuid()
      .notNull()
      .references(() => usuarios.id),
    /** Soma de quantidade × preço, antes dos descontos. */
    subtotal: integer().notNull(),
    descontoItens: integer().notNull(),
    /** Desconto dado no total, rateado entre os itens. */
    descontoGeral: integer().notNull(),
    total: integer().notNull(),
    troco: integer().notNull().default(0),
    /** Gerada pela tela; impede a mesma venda duas vezes (regra V2). */
    chaveIdempotencia: uuid().notNull(),
    observacao: text(),
    /** Quem liberou desconto acima do limite do vendedor (decisão 10). */
    descontoAutorizadoPor: uuid().references(() => usuarios.id),
    criadoEm: criadoEm(),
    canceladoPor: uuid().references(() => usuarios.id),
    canceladoEm: timestamp({ withTimezone: true }),
    motivoCancelamento: text(),
    /** Gerente que liberou o cancelamento feito no caixa de um vendedor. */
    cancelamentoAutorizadoPor: uuid().references(() => usuarios.id),
  },
  (t) => [
    foreignKey({
      name: 'vendas_loja_fk',
      columns: [t.lojaId, t.empresaId],
      foreignColumns: [lojas.id, lojas.empresaId],
    }),
    unique('vendas_loja_numero_uk').on(t.lojaId, t.numero),
    unique('vendas_empresa_chave_uk').on(t.empresaId, t.chaveIdempotencia),
    index('vendas_loja_criado_idx').on(t.lojaId, t.criadoEm),
    index('vendas_vendedor_idx').on(t.vendedorId),
    check('vendas_status_ck', sql`status in ('FINALIZADA', 'CANCELADA')`),
    check(
      'vendas_valores_ck',
      sql`subtotal >= 0 and desconto_itens >= 0 and desconto_geral >= 0 and troco >= 0
          and total >= 0 and total = subtotal - desconto_itens - desconto_geral`,
    ),
    check(
      'vendas_cancelamento_ck',
      sql`(status = 'CANCELADA') = (cancelado_por is not null and cancelado_em is not null and motivo_cancelamento is not null)`,
    ),
  ],
);

export const vendasItens = pgTable(
  'vendas_itens',
  {
    id: chavePrimaria(),
    vendaId: uuid()
      .notNull()
      .references(() => vendas.id),
    variacaoId: uuid()
      .notNull()
      .references(() => variacoes.id),
    quantidade: integer().notNull(),
    /** Preço de tabela no momento da venda (regra V3). */
    precoUnitario: integer().notNull(),
    descontoItem: integer().notNull(),
    /** Parte do desconto geral que coube a este item. */
    descontoRateado: integer().notNull(),
    total: integer().notNull(),
    /** Custo médio no momento da venda (regras C2 e V3), centavos com 4 casas. */
    custoUnitario: numeric({ precision: 14, scale: 4 }).notNull(),
  },
  (t) => [
    unique('vendas_itens_variacao_uk').on(t.vendaId, t.variacaoId),
    index('vendas_itens_variacao_idx').on(t.variacaoId),
    check('vendas_itens_quantidade_ck', sql`quantidade > 0`),
    check(
      'vendas_itens_valores_ck',
      sql`preco_unitario >= 0 and desconto_item >= 0 and desconto_rateado >= 0 and total >= 0
          and custo_unitario >= 0
          and total = quantidade::bigint * preco_unitario - desconto_item - desconto_rateado`,
    ),
  ],
);

export const vendasPagamentos = pgTable(
  'vendas_pagamentos',
  {
    id: chavePrimaria(),
    vendaId: uuid()
      .notNull()
      .references(() => vendas.id),
    formaPagamentoId: uuid()
      .notNull()
      .references(() => formasPagamento.id),
    valor: integer().notNull(),
    parcelas: integer().notNull().default(1),
    /** Só em dinheiro: quanto o cliente entregou (troco = recebido − valor). */
    valorRecebido: integer(),
  },
  (t) => [
    index('vendas_pagamentos_venda_idx').on(t.vendaId),
    index('vendas_pagamentos_forma_idx').on(t.formaPagamentoId),
    check('vendas_pagamentos_valor_ck', sql`valor > 0`),
    check('vendas_pagamentos_parcelas_ck', sql`parcelas between 1 and 24`),
    check('vendas_pagamentos_recebido_ck', sql`valor_recebido is null or valor_recebido >= valor`),
  ],
);

/**
 * Liberação dada por um gerente no caixa de um vendedor (e-mail e senha do gerente). Vale para
 * uma única operação, por poucos minutos, só para quem pediu e na loja em que pediu.
 */
export const autorizacoes = pgTable(
  'autorizacoes',
  {
    id: chavePrimaria(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id),
    lojaId: uuid()
      .notNull()
      .references(() => lojas.id),
    solicitanteId: uuid()
      .notNull()
      .references(() => usuarios.id),
    autorizadorId: uuid()
      .notNull()
      .references(() => usuarios.id),
    acoes: text().array().$type<AcaoAutorizacao[]>().notNull(),
    criadoEm: criadoEm(),
    expiraEm: timestamp({ withTimezone: true }).notNull(),
    usadaEm: timestamp({ withTimezone: true }),
    /** Venda em que foi usada (venda nova ou cancelamento). */
    vendaId: uuid().references(() => vendas.id),
  },
  (t) => [
    index('autorizacoes_solicitante_idx').on(t.solicitanteId, t.criadoEm),
    check('autorizacoes_uso_ck', sql`(usada_em is null) = (venda_id is null)`),
    check('autorizacoes_acoes_ck', sql`cardinality(acoes) > 0`),
  ],
);

/*
 * Trocas e devoluções (Fase 7). Regras D1–D8 de docs/arquitetura.md. Itens e vales usados são
 * gravados uma vez; a devolução só muda de CONFIRMADA para CANCELADA (gatilhos na migração 0011).
 */

/**
 * Devolução de itens de uma venda. O valor volta ao cliente em vale-troca (`valor_vale`, que
 * paga vendas seguintes) e/ou em dinheiro (`valor_reembolso`, pela forma escolhida).
 */
export const devolucoes = pgTable(
  'devolucoes',
  {
    id: chavePrimaria(),
    empresaId: uuid().notNull(),
    lojaId: uuid().notNull(),
    /** Sequencial por loja; é também o número do vale-troca. */
    numero: integer().notNull(),
    vendaId: uuid()
      .notNull()
      .references(() => vendas.id),
    status: text().$type<StatusDocumento>().notNull().default('CONFIRMADA'),
    motivo: text().notNull(),
    valorTotal: integer().notNull(),
    valorVale: integer().notNull(),
    valorReembolso: integer().notNull(),
    formaReembolsoId: uuid().references(() => formasPagamento.id),
    /** Gerente que liberou o reembolso feito por um vendedor (regra D4). */
    reembolsoAutorizadoPor: uuid().references(() => usuarios.id),
    chaveIdempotencia: uuid().notNull(),
    criadoPor: uuid()
      .notNull()
      .references(() => usuarios.id),
    criadoEm: criadoEm(),
    canceladoPor: uuid().references(() => usuarios.id),
    canceladoEm: timestamp({ withTimezone: true }),
    motivoCancelamento: text(),
  },
  (t) => [
    foreignKey({
      name: 'devolucoes_loja_fk',
      columns: [t.lojaId, t.empresaId],
      foreignColumns: [lojas.id, lojas.empresaId],
    }),
    unique('devolucoes_loja_numero_uk').on(t.lojaId, t.numero),
    unique('devolucoes_empresa_chave_uk').on(t.empresaId, t.chaveIdempotencia),
    index('devolucoes_loja_criado_idx').on(t.lojaId, t.criadoEm),
    index('devolucoes_venda_idx').on(t.vendaId),
    check('devolucoes_status_ck', sql`status in ('CONFIRMADA', 'CANCELADA')`),
    check(
      'devolucoes_valores_ck',
      sql`valor_vale >= 0 and valor_reembolso >= 0 and valor_total = valor_vale + valor_reembolso`,
    ),
    check('devolucoes_reembolso_ck', sql`(valor_reembolso > 0) = (forma_reembolso_id is not null)`),
    check(
      'devolucoes_cancelamento_ck',
      sql`(status = 'CANCELADA') = (cancelado_por is not null and cancelado_em is not null and motivo_cancelamento is not null)`,
    ),
  ],
);

export const devolucoesItens = pgTable(
  'devolucoes_itens',
  {
    id: chavePrimaria(),
    devolucaoId: uuid()
      .notNull()
      .references(() => devolucoes.id),
    vendaItemId: uuid()
      .notNull()
      .references(() => vendasItens.id),
    variacaoId: uuid()
      .notNull()
      .references(() => variacoes.id),
    quantidade: integer().notNull(),
    /** Parte do que o cliente pagou pelo item (regra D2). */
    valor: integer().notNull(),
    /** Custo com que o item saiu na venda: é com ele que volta (regra D3). */
    custoUnitario: numeric({ precision: 14, scale: 4 }).notNull(),
    destino: text().$type<DestinoDevolucao>().notNull(),
  },
  (t) => [
    unique('devolucoes_itens_item_uk').on(t.devolucaoId, t.vendaItemId),
    index('devolucoes_itens_venda_item_idx').on(t.vendaItemId),
    index('devolucoes_itens_variacao_idx').on(t.variacaoId),
    check('devolucoes_itens_quantidade_ck', sql`quantidade > 0`),
    check('devolucoes_itens_valores_ck', sql`valor >= 0 and custo_unitario >= 0`),
    check('devolucoes_itens_destino_ck', sql`destino in ('ESTOQUE', 'DEFEITO')`),
  ],
);

/** Vale-troca usado para pagar uma venda (regra D5). */
export const vendasVales = pgTable(
  'vendas_vales',
  {
    id: chavePrimaria(),
    vendaId: uuid()
      .notNull()
      .references(() => vendas.id),
    devolucaoId: uuid()
      .notNull()
      .references(() => devolucoes.id),
    valor: integer().notNull(),
  },
  (t) => [
    unique('vendas_vales_uk').on(t.vendaId, t.devolucaoId),
    index('vendas_vales_devolucao_idx').on(t.devolucaoId),
    check('vendas_vales_valor_ck', sql`valor > 0`),
  ],
);
