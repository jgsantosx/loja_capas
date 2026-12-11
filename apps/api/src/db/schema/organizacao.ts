import { PAPEIS, type AtualizarConfiguracoes } from '@loja/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { atualizadoEm, chavePrimaria, criadoEm } from './colunas.js';

export const papelUsuario = pgEnum('papel_usuario', PAPEIS);

export const empresas = pgTable('empresas', {
  id: chavePrimaria(),
  nome: text().notNull(),
  /** CPF ou CNPJ normalizado (sem pontuação). */
  documento: text(),
  /** Parcial: o que faltar vem de CONFIGURACOES_PADRAO (packages/shared). */
  configuracoes: jsonb().$type<AtualizarConfiguracoes>().notNull().default({}),
  ativo: boolean().notNull().default(true),
  criadoEm: criadoEm(),
  atualizadoEm: atualizadoEm(),
});

export const lojas = pgTable(
  'lojas',
  {
    id: chavePrimaria(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id),
    nome: text().notNull(),
    codigo: text().notNull(),
    ativo: boolean().notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('lojas_empresa_codigo_uk').on(t.empresaId, t.codigo),
    // Alvo das chaves compostas (loja + empresa) do estoque.
    unique('lojas_id_empresa_uk').on(t.id, t.empresaId),
  ],
);

export const usuarios = pgTable(
  'usuarios',
  {
    id: chavePrimaria(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id),
    nome: text().notNull(),
    email: text().notNull(),
    senhaHash: text().notNull(),
    papel: papelUsuario().notNull(),
    ativo: boolean().notNull().default(true),
    ultimoAcessoEm: timestamp({ withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('usuarios_email_uk').on(t.email),
    index('usuarios_empresa_idx').on(t.empresaId),
    check('usuarios_email_minusculo_ck', sql`${t.email} = lower(${t.email})`),
  ],
);

export const usuariosLojas = pgTable(
  'usuarios_lojas',
  {
    usuarioId: uuid()
      .notNull()
      .references(() => usuarios.id, { onDelete: 'cascade' }),
    lojaId: uuid()
      .notNull()
      .references(() => lojas.id),
  },
  (t) => [primaryKey({ columns: [t.usuarioId, t.lojaId] })],
);

/**
 * Sessões de login. O cookie guarda um token aleatório; aqui fica só o hash SHA-256 dele,
 * então um vazamento desta tabela não permite assumir sessões.
 */
export const sessoes = pgTable(
  'sessoes',
  {
    id: chavePrimaria(),
    tokenHash: text().notNull(),
    usuarioId: uuid()
      .notNull()
      .references(() => usuarios.id, { onDelete: 'cascade' }),
    /** Loja em que o usuário está operando nesta sessão. */
    lojaId: uuid().references(() => lojas.id),
    ip: text(),
    userAgent: text(),
    criadoEm: criadoEm(),
    ultimoAcessoEm: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiraEm: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('sessoes_token_hash_uk').on(t.tokenHash),
    index('sessoes_usuario_idx').on(t.usuarioId),
    index('sessoes_expira_idx').on(t.expiraEm),
  ],
);
