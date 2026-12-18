import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditoria, sessoes } from '../src/db/schema/index.js';
import {
  API,
  type Ambiente,
  criarAmbiente,
  criarEmpresa,
  criarUsuario,
  type EmpresaTeste,
  SENHA_PADRAO,
} from './ambiente.js';

let amb: Ambiente;
let empresa: EmpresaTeste;

beforeAll(async () => {
  amb = await criarAmbiente();
  empresa = await criarEmpresa(amb.banco, { lojas: ['L01', 'L02'] });
});
afterAll(() => amb.fechar());

describe('rotas públicas e protegidas (A1)', () => {
  it('saúde responde sem login', async () => {
    const r = await amb.anonimo().get(`${API}/saude`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ status: 'ok', banco: 'ok' });
  });

  it('rota protegida sem cookie responde 401 no formato padrão', async () => {
    const r = await amb.anonimo().get(`${API}/auth/sessao`);
    expect(r.status).toBe(401);
    expect(r.body).toEqual({
      erro: { codigo: 'NAO_AUTENTICADO', mensagem: 'Faça login para continuar.' },
    });
  });

  it('cookie adulterado responde 401', async () => {
    const r = await amb.anonimo().get(`${API}/auth/sessao`).set('Cookie', 'sessao=inventado');
    expect(r.status).toBe(401);
  });

  it('JSON malformado responde 400 em português', async () => {
    const r = await amb
      .anonimo()
      .post(`${API}/auth/login`)
      .set('Content-Type', 'application/json')
      .send('{email:');
    expect(r.status).toBe(400);
    expect(r.body.erro.mensagem).toBe('Corpo da requisição inválido (JSON malformado).');
  });
});

describe('login', () => {
  it('grava cookie httpOnly/SameSite=Lax, aceita e-mail com maiúsculas e devolve a sessão', async () => {
    const u = await criarUsuario(amb.banco, {
      empresaId: empresa.empresaId,
      papel: 'VENDEDOR',
      lojaIds: [empresa.lojaIds[0]!],
    });
    const r = await amb
      .anonimo()
      .post(`${API}/auth/login`)
      .send({ email: u.email.toUpperCase(), senha: SENHA_PADRAO });

    expect(r.status).toBe(200);
    const cookie = String(r.headers['set-cookie']);
    expect(cookie).toMatch(/^sessao=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(r.body.usuario).toMatchObject({ email: u.email, papel: 'VENDEDOR' });
    // Uma única loja: selecionada automaticamente.
    expect(r.body.lojaAtiva.id).toBe(empresa.lojaIds[0]);
    expect(r.body.permissoes).toContain('vendas.registrar');
    expect(r.body.permissoes).not.toContain('vendas.cancelar');
  });

  it('guarda só o hash do token no banco', async () => {
    const u = await criarUsuario(amb.banco, { empresaId: empresa.empresaId, papel: 'ADMIN' });
    const r = await amb
      .anonimo()
      .post(`${API}/auth/login`)
      .send({ email: u.email, senha: SENHA_PADRAO });
    const token = String(r.headers['set-cookie']).match(/sessao=([^;]+)/)![1]!;
    const [s] = await amb.banco.select().from(sessoes).where(eq(sessoes.usuarioId, u.id));
    expect(s!.tokenHash).not.toBe(token);
    expect(s!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('mesma mensagem para senha errada e e-mail inexistente (A3), e registra a falha', async () => {
    const u = await criarUsuario(amb.banco, { empresaId: empresa.empresaId, papel: 'ADMIN' });
    const senhaErrada = await amb
      .anonimo()
      .post(`${API}/auth/login`)
      .send({ email: u.email, senha: 'errada' });
    const inexistente = await amb
      .anonimo()
      .post(`${API}/auth/login`)
      .send({ email: 'ninguem@teste.local', senha: 'qualquer' });

    expect(senhaErrada.status).toBe(401);
    expect(inexistente.status).toBe(401);
    expect(senhaErrada.body).toEqual(inexistente.body);
    expect(senhaErrada.body.erro.mensagem).toBe('E-mail ou senha inválidos.');

    const falhas = await amb.banco
      .select()
      .from(auditoria)
      .where(and(eq(auditoria.entidadeId, u.id), eq(auditoria.acao, 'LOGIN_FALHOU')));
    expect(falhas).toHaveLength(1);
  });

  it('usuário inativo não entra', async () => {
    const u = await criarUsuario(amb.banco, {
      empresaId: empresa.empresaId,
      papel: 'ADMIN',
      ativo: false,
    });
    const r = await amb
      .anonimo()
      .post(`${API}/auth/login`)
      .send({ email: u.email, senha: SENHA_PADRAO });
    expect(r.status).toBe(401);
  });
});

describe('sessão', () => {
  it('logout encerra a sessão: o mesmo cookie deixa de valer', async () => {
    const u = await criarUsuario(amb.banco, { empresaId: empresa.empresaId, papel: 'ADMIN' });
    const agente = await amb.logar(u.email);
    const r1 = await agente.get(`${API}/auth/sessao`);
    const cookie = r1.request.getHeader?.('Cookie');
    expect(r1.status).toBe(200);

    expect((await agente.post(`${API}/auth/logout`)).status).toBe(204);
    // Reenvia o cookie antigo explicitamente (o agente já o apagou).
    const r2 = await amb.anonimo().get(`${API}/auth/sessao`).set('Cookie', String(cookie));
    expect(r2.status).toBe(401);
  });

  it('sessão expirada responde 401', async () => {
    const u = await criarUsuario(amb.banco, { empresaId: empresa.empresaId, papel: 'ADMIN' });
    const agente = await amb.logar(u.email);
    await amb.banco
      .update(sessoes)
      .set({ expiraEm: sql`now() - interval '1 minute'` })
      .where(eq(sessoes.usuarioId, u.id));
    expect((await agente.get(`${API}/auth/sessao`)).status).toBe(401);
  });

  it('com várias lojas, nenhuma é ativada até o usuário escolher', async () => {
    const u = await criarUsuario(amb.banco, {
      empresaId: empresa.empresaId,
      papel: 'GERENTE',
      lojaIds: empresa.lojaIds,
    });
    const agente = await amb.logar(u.email);
    const sessao = await agente.get(`${API}/auth/sessao`);
    expect(sessao.body.lojaAtiva).toBeNull();
    expect(sessao.body.lojas).toHaveLength(2);

    const r = await agente.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[1] });
    expect(r.status).toBe(200);
    expect(r.body.lojaAtiva.id).toBe(empresa.lojaIds[1]);
  });

  it('não permite escolher loja sem vínculo', async () => {
    const u = await criarUsuario(amb.banco, {
      empresaId: empresa.empresaId,
      papel: 'VENDEDOR',
      lojaIds: [empresa.lojaIds[0]!],
    });
    const agente = await amb.logar(u.email);
    const r = await agente.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[1] });
    expect(r.status).toBe(403);
  });
});

describe('troca de senha (A5)', () => {
  it('exige a senha atual correta', async () => {
    const u = await criarUsuario(amb.banco, { empresaId: empresa.empresaId, papel: 'ADMIN' });
    const agente = await amb.logar(u.email);
    const r = await agente
      .put(`${API}/auth/senha`)
      .send({ senhaAtual: 'errada', novaSenha: 'nova-senha-123' });
    expect(r.status).toBe(422);
    expect(r.body.erro.codigo).toBe('SENHA_ATUAL_INCORRETA');
  });

  it('troca a senha, mantém a sessão atual e encerra as outras', async () => {
    const u = await criarUsuario(amb.banco, { empresaId: empresa.empresaId, papel: 'ADMIN' });
    const atual = await amb.logar(u.email);
    const outra = await amb.logar(u.email);

    const r = await atual
      .put(`${API}/auth/senha`)
      .send({ senhaAtual: SENHA_PADRAO, novaSenha: 'nova-senha-123' });
    expect(r.status).toBe(204);

    expect((await atual.get(`${API}/auth/sessao`)).status).toBe(200);
    expect((await outra.get(`${API}/auth/sessao`)).status).toBe(401);
    await expect(amb.logar(u.email)).rejects.toThrow();
    await expect(amb.logar(u.email, 'nova-senha-123')).resolves.toBeDefined();
  });
});

describe('limite de tentativas de login (A4)', () => {
  it('bloqueia com 429 depois do limite por minuto', async () => {
    const restrito = await criarAmbiente({ LOGIN_LIMITE_POR_MINUTO: '3' });
    try {
      const cliente = restrito.anonimo();
      const corpo = { email: 'x@teste.local', senha: 'qualquer' };
      for (let i = 0; i < 3; i++) {
        expect((await cliente.post(`${API}/auth/login`).send(corpo)).status).toBe(401);
      }
      const bloqueado = await cliente.post(`${API}/auth/login`).send(corpo);
      expect(bloqueado.status).toBe(429);
      expect(bloqueado.body.erro.codigo).toBe('MUITAS_TENTATIVAS');
    } finally {
      await restrito.fechar();
    }
  });

  it('a troca de senha também bloqueia com 429 depois do limite (senha atual errada)', async () => {
    const restrito = await criarAmbiente({ LOGIN_LIMITE_POR_MINUTO: '3' });
    try {
      const e = await criarEmpresa(restrito.banco);
      const u = await criarUsuario(restrito.banco, {
        empresaId: e.empresaId,
        papel: 'VENDEDOR',
        lojaIds: e.lojaIds,
      });
      const logado = await restrito.logar(u.email);
      const corpo = { senhaAtual: 'chute-errado-1', novaSenha: 'nova-senha-123' };
      for (let i = 0; i < 3; i++) {
        const r = await logado.put(`${API}/auth/senha`).send(corpo);
        expect(r.status).toBe(422);
        expect(r.body.erro.codigo).toBe('SENHA_ATUAL_INCORRETA');
      }
      const bloqueado = await logado
        .put(`${API}/auth/senha`)
        .send({ senhaAtual: SENHA_PADRAO, novaSenha: 'nova-senha-123' });
      expect(bloqueado.status).toBe(429);
      expect(bloqueado.body.erro.codigo).toBe('MUITAS_TENTATIVAS');
      // Bloqueada, a tentativa nem chega a conferir a senha: a atual continua valendo.
      await expect(restrito.logar(u.email)).resolves.toBeDefined();
    } finally {
      await restrito.fechar();
    }
  });

  it('a liberação do gerente no caixa (POST /autorizacoes) também bloqueia com 429 depois do limite', async () => {
    const restrito = await criarAmbiente({ LOGIN_LIMITE_POR_MINUTO: '3' });
    try {
      const e = await criarEmpresa(restrito.banco);
      const gerente = await criarUsuario(restrito.banco, {
        empresaId: e.empresaId,
        papel: 'GERENTE',
        lojaIds: e.lojaIds,
      });
      const vendedor = await criarUsuario(restrito.banco, {
        empresaId: e.empresaId,
        papel: 'VENDEDOR',
        lojaIds: e.lojaIds,
      });
      const caixa = await restrito.logar(vendedor.email);
      // Força bruta na senha do gerente pelo caixa do vendedor.
      const chute = { email: gerente.email, senha: 'chute-errado-1', acoes: ['DESCONTO'] };
      for (let i = 0; i < 3; i++) {
        const r = await caixa.post(`${API}/autorizacoes`).send(chute);
        expect(r.status, JSON.stringify(r.body)).toBe(422);
        expect(r.body.erro.codigo).toBe('AUTORIZACAO_NEGADA');
      }
      const bloqueado = await caixa
        .post(`${API}/autorizacoes`)
        .send({ ...chute, senha: SENHA_PADRAO });
      expect(bloqueado.status).toBe(429);
      expect(bloqueado.body.erro.codigo).toBe('MUITAS_TENTATIVAS');
      // Bloqueada, nem a senha certa gera autorização.
      const { rows } = await restrito.banco.execute<{ n: number }>(
        sql`select count(*)::int as n from autorizacoes where empresa_id = ${e.empresaId}`,
      );
      expect(rows[0]!.n).toBe(0);
      // O contador é da rota (A4): o login continua com o dele.
      await expect(restrito.logar(gerente.email)).resolves.toBeDefined();
    } finally {
      await restrito.fechar();
    }
  });
});
