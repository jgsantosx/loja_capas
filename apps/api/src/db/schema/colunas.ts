import { sql } from 'drizzle-orm';
import { timestamp, uuid } from 'drizzle-orm/pg-core';

/** Chave primária UUIDv7 gerada pelo próprio PostgreSQL 18 (ordenável por tempo). */
export const chavePrimaria = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

export const criadoEm = () => timestamp({ withTimezone: true }).notNull().defaultNow();

export const atualizadoEm = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
