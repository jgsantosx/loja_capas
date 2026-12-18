import type { ArgumentsHost } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { DrizzleQueryError } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FiltroErros } from './filtro-erros.js';

/** Executa o filtro e devolve o status, o corpo da resposta e o que foi para o log. */
function filtrar(erro: unknown) {
  const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  const resposta = { status: vi.fn(), json: vi.fn() };
  resposta.status.mockReturnValue(resposta);
  const host = {
    switchToHttp: () => ({ getResponse: () => resposta }),
  } as unknown as ArgumentsHost;
  new FiltroErros().catch(erro, host);
  return {
    status: resposta.status.mock.calls[0]?.[0] as number,
    corpo: resposta.json.mock.calls[0]?.[0] as unknown,
    log: log.mock.calls.map((c) => String(c[0])).join('\n'),
  };
}

/** Erro como o driver `pg` entrega (o Drizzle o põe em `cause`). */
function erroDoPostgres(code: string, message: string, detail?: string) {
  return Object.assign(new Error(message), { code, severity: 'ERROR', detail });
}

afterEach(() => vi.restoreAllMocks());

describe('FiltroErros: log de erro inesperado do banco', () => {
  it('registra o SQL e a causa, sem os parâmetros nem o detail do Postgres (LGPD)', () => {
    const sql = 'insert into "usuarios" ("nome", "email", "senha_hash") values ($1, $2, $3)';
    const params = ['Ana Souza', 'ana@exemplo.com', '$argon2id$v=19$segredo'];
    const causa = erroDoPostgres(
      '40P01',
      'deadlock detected',
      'Process 1 waits for ShareLock; (ana@exemplo.com)',
    );
    const erro = new DrizzleQueryError(sql, params, causa);
    // Premissa do teste: a mensagem original do Drizzle traz os valores.
    expect(erro.message).toContain('ana@exemplo.com');

    const r = filtrar(erro);

    expect(r.status).toBe(500);
    expect(r.corpo).toEqual({
      erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno. Tente novamente.' },
    });
    expect(r.log).toContain(sql);
    expect(r.log).toContain('40P01');
    expect(r.log).toContain('deadlock detected');
    for (const valor of [...params, 'ShareLock']) expect(r.log).not.toContain(valor);
  });

  it('sem causa do Postgres (conexão caiu), registra o SQL e a mensagem do driver', () => {
    const erro = new DrizzleQueryError(
      'select 1 where $1',
      ['123.456.789-00'],
      new Error('timeout'),
    );
    const r = filtrar(erro);
    expect(r.status).toBe(500);
    expect(r.log).toContain('select 1 where $1');
    expect(r.log).toContain('timeout');
    expect(r.log).not.toContain('123.456.789-00');
  });

  it('as violações conhecidas continuam virando resposta, sem log', () => {
    const erro = new DrizzleQueryError(
      'insert into "fornecedores" ("cnpj") values ($1)',
      ['12345678000199'],
      Object.assign(erroDoPostgres('23505', 'duplicate key'), { constraint: 'qualquer' }),
    );
    const r = filtrar(erro);
    expect(r.status).toBe(409);
    expect(r.log).toBe('');
  });

  it('outros erros continuam com a pilha', () => {
    const erro = new TypeError('x is not a function');
    const r = filtrar(erro);
    expect(r.status).toBe(500);
    expect(r.log).toBe(erro.stack);
    expect(r.log).toContain('filtro-erros.test.ts');
  });
});
