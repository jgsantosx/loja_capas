import { ConsoleLogger } from '@nestjs/common';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { carregarEnv } from '../src/config/env.js';
import { criarApp } from '../src/criar-app.js';

/**
 * A documentação (/api/docs) é montada na partida, sem consultar o banco: o endereço do banco
 * aqui não precisa existir.
 */
async function statusDaDocumentacao(fonte: Record<string, string>): Promise<number> {
  const env = carregarEnv({
    DATABASE_URL: 'postgres://ninguem:nada@127.0.0.1:1/nada',
    LOGIN_LIMITE_POR_MINUTO: '1000',
    ...fonte,
  });
  const app = await criarApp(env);
  await app.init();
  try {
    return (await request(app.getHttpServer()).get('/api/docs/')).status;
  } finally {
    await app.close();
  }
}

// Em produção o Nest registra a partida no log; aqui ela só polui a saída dos testes.
beforeEach(() => {
  vi.spyOn(ConsoleLogger.prototype, 'log').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('documentação da API (/api/docs)', () => {
  it('em produção, sem DOCS_HABILITADA, não é montada', async () => {
    expect(await statusDaDocumentacao({ NODE_ENV: 'production', COOKIE_SEGURO: 'true' })).toBe(404);
  });

  it('em produção, com DOCS_HABILITADA=true, é montada', async () => {
    expect(
      await statusDaDocumentacao({
        NODE_ENV: 'production',
        COOKIE_SEGURO: 'true',
        DOCS_HABILITADA: 'true',
      }),
    ).toBe(200);
  });
});
