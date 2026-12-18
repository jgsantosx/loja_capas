import { describe, expect, it } from 'vitest';
import { carregarEnv } from './env.js';

const BASE = { DATABASE_URL: 'postgres://loja:loja@localhost:5433/loja' };
const PRODUCAO = { ...BASE, NODE_ENV: 'production', COOKIE_SEGURO: 'true' };

describe('validação na partida', () => {
  it('sem DATABASE_URL a API não sobe', () => {
    expect(() => carregarEnv({})).toThrow(/Configuração inválida:\n {2}- DATABASE_URL: /);
    expect(() => carregarEnv({ DATABASE_URL: '' })).toThrow(/DATABASE_URL é obrigatória/);
  });

  it('lista todos os problemas de uma vez', () => {
    const erro = (() => {
      try {
        carregarEnv({ PORTA: '0', LOGIN_LIMITE_POR_MINUTO: 'muitos' });
      } catch (e) {
        return (e as Error).message;
      }
      return '';
    })();
    expect(erro).toMatch(/- PORTA: /);
    expect(erro).toMatch(/- DATABASE_URL: /);
    expect(erro).toMatch(/- LOGIN_LIMITE_POR_MINUTO: /);
  });

  it('em produção, COOKIE_SEGURO precisa ser true (cookie só por HTTPS)', () => {
    const mensagem = 'Em produção, COOKIE_SEGURO deve ser true (exige HTTPS).';
    expect(() => carregarEnv({ ...BASE, NODE_ENV: 'production' })).toThrow(mensagem);
    expect(() => carregarEnv({ ...BASE, NODE_ENV: 'production', COOKIE_SEGURO: 'false' })).toThrow(
      mensagem,
    );
    expect(() => carregarEnv({ ...BASE, NODE_ENV: 'production', COOKIE_SEGURO: '0' })).toThrow(
      mensagem,
    );
    expect(carregarEnv(PRODUCAO).COOKIE_SEGURO).toBe(true);
    expect(carregarEnv({ ...PRODUCAO, COOKIE_SEGURO: '1' }).COOKIE_SEGURO).toBe(true);
    // Fora de produção (HTTP local) o cookie sem Secure continua permitido.
    expect(carregarEnv(BASE).COOKIE_SEGURO).toBe(false);
    expect(carregarEnv({ ...BASE, NODE_ENV: 'test' }).COOKIE_SEGURO).toBe(false);
  });
});

describe('DOCS_HABILITADA', () => {
  it('sem a variável: desligada em produção, ligada em desenvolvimento e nos testes', () => {
    expect(carregarEnv(PRODUCAO).DOCS_HABILITADA).toBe(false);
    expect(carregarEnv(BASE).DOCS_HABILITADA).toBe(true);
    expect(carregarEnv({ ...BASE, NODE_ENV: 'development' }).DOCS_HABILITADA).toBe(true);
    expect(carregarEnv({ ...BASE, NODE_ENV: 'test' }).DOCS_HABILITADA).toBe(true);
  });

  it('a variável explícita vale nos dois casos', () => {
    expect(carregarEnv({ ...PRODUCAO, DOCS_HABILITADA: 'true' }).DOCS_HABILITADA).toBe(true);
    expect(carregarEnv({ ...PRODUCAO, DOCS_HABILITADA: '1' }).DOCS_HABILITADA).toBe(true);
    expect(carregarEnv({ ...BASE, DOCS_HABILITADA: 'false' }).DOCS_HABILITADA).toBe(false);
    expect(carregarEnv({ ...BASE, DOCS_HABILITADA: '0' }).DOCS_HABILITADA).toBe(false);
  });

  it('valor fora de true/false/1/0 é recusado na partida', () => {
    expect(() => carregarEnv({ ...BASE, DOCS_HABILITADA: 'sim' })).toThrow(/DOCS_HABILITADA/);
  });
});
