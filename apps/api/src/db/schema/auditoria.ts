import type { AcaoAuditoria } from '@loja/shared';
import { index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { chavePrimaria, criadoEm } from './colunas.js';
import { empresas, usuarios } from './organizacao.js';

/**
 * Registro de alterações de cadastro e eventos de acesso (regra A8).
 * Somente INSERT: UPDATE, DELETE e TRUNCATE são bloqueados por trigger (migração 0001).
 */
export const auditoria = pgTable(
  'auditoria',
  {
    id: chavePrimaria(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id),
    /** Vazio em ações do próprio sistema (ex.: carga inicial). */
    usuarioId: uuid().references(() => usuarios.id),
    entidade: text().notNull(),
    entidadeId: uuid(),
    acao: text().$type<AcaoAuditoria>().notNull(),
    antes: jsonb().$type<Record<string, unknown>>(),
    depois: jsonb().$type<Record<string, unknown>>(),
    ip: text(),
    criadoEm: criadoEm(),
  },
  (t) => [
    index('auditoria_entidade_idx').on(t.empresaId, t.entidade, t.entidadeId),
    index('auditoria_data_idx').on(t.empresaId, t.criadoEm),
  ],
);
