import { sql } from 'drizzle-orm';
import { text, timestamp, uuid } from 'drizzle-orm/pg-core';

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

/**
 * Versão normalizada (minúsculas, sem acento) de uma coluna de texto, calculada pelo banco.
 * Base dos índices únicos que impedem "Preto" e "PRETO" ao mesmo tempo (regra K5).
 */
export const chaveDe = (coluna: string) =>
  text().generatedAlwaysAs(sql.raw(`normalizar_texto("${coluna}")`));
