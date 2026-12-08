import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { migrar } from '../src/db/migrar.js';
import { BANCO_MODELO, trocarBanco } from './banco-teste.js';

declare module 'vitest' {
  export interface ProvidedContext {
    urlAdminBanco: string;
  }
}

/**
 * Prepara um PostgreSQL 18 real para os testes:
 * - sem TEST_DATABASE_URL: sobe um contêiner descartável (Testcontainers);
 * - com TEST_DATABASE_URL: usa esse servidor (ex.: o do docker compose).
 * Aplica as migrações num banco-modelo; cada arquivo de teste clona o modelo em um banco próprio.
 */
export default async function setup(projeto: TestProject) {
  let conteiner: StartedPostgreSqlContainer | undefined;
  let urlAdmin = process.env.TEST_DATABASE_URL;
  if (!urlAdmin) {
    conteiner = await new PostgreSqlContainer('postgres:18-alpine').start();
    urlAdmin = conteiner.getConnectionUri();
  }

  const cliente = new pg.Client({ connectionString: urlAdmin });
  await cliente.connect();
  await cliente.query(`DROP DATABASE IF EXISTS ${BANCO_MODELO} WITH (FORCE)`);
  await cliente.query(`CREATE DATABASE ${BANCO_MODELO}`);
  await cliente.end();
  await migrar(trocarBanco(urlAdmin, BANCO_MODELO));

  projeto.provide('urlAdminBanco', urlAdmin);

  return async () => {
    await conteiner?.stop();
  };
}
