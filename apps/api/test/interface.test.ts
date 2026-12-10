import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, type Ambiente, criarAmbiente } from './ambiente.js';

// Em produção a API serve também a interface compilada (WEB_DIST).
let amb: Ambiente;
let pasta: string;

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'web-dist-'));
  mkdirSync(join(pasta, 'assets'));
  writeFileSync(join(pasta, 'index.html'), '<!doctype html><div id="raiz"></div>');
  writeFileSync(join(pasta, 'assets', 'app-123.js'), 'console.log(1)');
  amb = await criarAmbiente({ WEB_DIST: pasta });
});

afterAll(async () => {
  await amb?.fechar();
  rmSync(pasta, { recursive: true, force: true });
});

describe('interface servida pela API', () => {
  it('devolve o index.html na raiz e nas rotas da interface, sem cache', async () => {
    for (const rota of ['/', '/produtos', '/produtos/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b']) {
      const r = await amb.anonimo().get(rota);
      expect(r.status, rota).toBe(200);
      expect(r.headers['content-type']).toContain('text/html');
      expect(r.headers['cache-control']).toBe('no-cache');
      expect(r.text).toContain('id="raiz"');
    }
  });

  it('serve os arquivos com hash em cache longo e 404 para os que não existem', async () => {
    const r = await amb.anonimo().get('/assets/app-123.js');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toContain('immutable');
    expect((await amb.anonimo().get('/assets/outro.js')).status).toBe(404);
  });

  it('não engole as rotas da API', async () => {
    expect((await amb.anonimo().get(`${API}/saude`)).body.status).toBe('ok');
    const r = await amb.anonimo().get(`${API}/nao-existe`);
    expect(r.status).toBe(404);
    expect(r.body.erro.codigo).toBe('NAO_ENCONTRADO');
    expect((await amb.anonimo().get(`${API}/produtos`)).status).toBe(401);
  });
});
