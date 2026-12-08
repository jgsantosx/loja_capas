import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.js';

export type Banco = NodePgDatabase<typeof schema> & { $client: pg.Pool };
export type Transacao = Parameters<Parameters<Banco['transaction']>[0]>[0];
/** Qualquer coisa que execute consultas: o banco ou uma transação em andamento. */
export type Executor = Banco | Transacao;

/** Token de injeção do banco. */
export const BANCO = Symbol('BANCO');

export function criarBanco(url: string, poolMax = 10): Banco {
  const pool = new pg.Pool({ connectionString: url, max: poolMax });
  return drizzle({ client: pool, schema, casing: 'snake_case' });
}

export { schema };
