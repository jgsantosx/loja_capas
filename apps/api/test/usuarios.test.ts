import { and, desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditoria, usuarios } from '../src/db/schema/index.js';
import {
  API,
  type Agente,
  type Ambiente,
  criarAmbiente,
  criarEmpresa,
  criarUsuario,
  type EmpresaTeste,
} from './ambiente.js';

let amb: Ambiente;
let empresa: EmpresaTeste;
let admin: { id: string; email: string };
let comoAdmin: Agente;

beforeAll(async () => {
  amb = await criarAmbiente();
  empresa = await criarEmpresa(amb.banco, { lojas: ['L01', 'L02'] });
  admin = await criarUsuario(amb.banco, { empresaId: empresa.empresaId, papel: 'ADMIN' });
  comoAdmin = await amb.logar(admin.email);
});
afterAll(() => amb.fechar());

const novoVendedor = (extra: Record<string, unknown> = {}) => ({
  nome: 'Maria Vendedora',
  email: `maria${Math.random().toString(36).slice(2, 8)}@teste.local`,
  senha: 'senha-forte-123',
  papel: 'VENDEDOR',
  lojaIds: [empresa.lojaIds[0]],
  ...extra,
});

describe('permissões', () => {
  it('gerente e vendedor não gerenciam usuários (403)', async () => {
    for (const papel of ['GERENTE', 'VENDEDOR'] as const) {
      const u = await criarUsuario(amb.banco, {
        empresaId: empresa.empresaId,
        papel,
        lojaIds: [empresa.lojaIds[0]!],
      });
      const agente = await amb.logar(u.email);
      const r = await agente.get(`${API}/usuarios`);
      expect(r.status).toBe(403);
      expect(r.body.erro.codigo).toBe('SEM_PERMISSAO');
    }
  });

  it('mudança de perfil vale na hora, sem novo login', async () => {
    const u = await criarUsuario(amb.banco, {
      empresaId: empresa.empresaId,
      papel: 'VENDEDOR',
      lojaIds: [empresa.lojaIds[0]!],
    });
    const agente = await amb.logar(u.email);
    expect((await agente.get(`${API}/auditoria`)).status).toBe(403);
    await comoAdmin.patch(`${API}/usuarios/${u.id}`).send({ papel: 'GERENTE' }).expect(200);
    expect((await agente.get(`${API}/auditoria`)).status).toBe(200);
  });
});

describe('cadastro', () => {
  it('cria vendedor e audita sem expor a senha', async () => {
    const dados = novoVendedor();
    const r = await comoAdmin.post(`${API}/usuarios`).send(dados);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      nome: dados.nome,
      email: dados.email,
      papel: 'VENDEDOR',
      ativo: true,
    });
    expect(r.body.lojaIds).toEqual([empresa.lojaIds[0]]);
    expect(r.body).not.toHaveProperty('senhaHash');

    const [registro] = await amb.banco
      .select()
      .from(auditoria)
      .where(and(eq(auditoria.entidadeId, r.body.id), eq(auditoria.acao, 'CRIAR')));
    expect(registro!.usuarioId).toBe(admin.id);
    expect(JSON.stringify(registro!.depois)).not.toMatch(/senha/i);

    // O novo usuário consegue entrar com a senha definida.
    await expect(amb.logar(dados.email, dados.senha)).resolves.toBeDefined();
  });

  it('e-mail duplicado responde 409 com mensagem clara', async () => {
    const dados = novoVendedor();
    await comoAdmin.post(`${API}/usuarios`).send(dados).expect(201);
    const r = await comoAdmin
      .post(`${API}/usuarios`)
      .send({ ...dados, email: dados.email.toUpperCase() });
    expect(r.status).toBe(409);
    expect(r.body.erro).toEqual({
      codigo: 'DUPLICIDADE',
      mensagem: 'Já existe um usuário com este e-mail.',
    });
  });

  it('gerente/vendedor precisam de loja; admin não', async () => {
    const semLoja = await comoAdmin.post(`${API}/usuarios`).send(novoVendedor({ lojaIds: [] }));
    expect(semLoja.status).toBe(422);
    expect(semLoja.body.erro.codigo).toBe('USUARIO_SEM_LOJA');

    const adminSemLoja = await comoAdmin
      .post(`${API}/usuarios`)
      .send(novoVendedor({ papel: 'ADMIN', lojaIds: [] }));
    expect(adminSemLoja.status).toBe(201);
  });

  it('recusa loja de outra empresa', async () => {
    const outra = await criarEmpresa(amb.banco, { nome: 'Outra', lojas: ['X01'] });
    const r = await comoAdmin
      .post(`${API}/usuarios`)
      .send(novoVendedor({ lojaIds: outra.lojaIds }));
    expect(r.status).toBe(422);
    expect(r.body.erro.codigo).toBe('LOJA_INVALIDA');
  });

  it('valida campos e responde em português', async () => {
    const r = await comoAdmin
      .post(`${API}/usuarios`)
      .send({ nome: 'A', email: 'x', senha: '1', papel: 'CHEFE', extra: 1 });
    expect(r.status).toBe(400);
    expect(r.body.erro.codigo).toBe('VALIDACAO');
    const campos = r.body.erro.detalhes.map((d: { campo: string }) => d.campo);
    expect(campos).toEqual(expect.arrayContaining(['nome', 'email', 'senha', 'papel']));
  });
});

describe('alteração', () => {
  it('audita só os campos que mudaram', async () => {
    const criado = (await comoAdmin.post(`${API}/usuarios`).send(novoVendedor())).body;
    await comoAdmin
      .patch(`${API}/usuarios/${criado.id}`)
      .send({ nome: 'Maria Souza', lojaIds: empresa.lojaIds })
      .expect(200);

    const [registro] = await amb.banco
      .select()
      .from(auditoria)
      .where(and(eq(auditoria.entidadeId, criado.id), eq(auditoria.acao, 'ATUALIZAR')))
      .orderBy(desc(auditoria.criadoEm));
    expect(Object.keys(registro!.depois!).sort()).toEqual(['lojaIds', 'nome']);
    expect(registro!.antes).toMatchObject({ nome: 'Maria Vendedora' });
  });

  it('admin não pode inativar nem rebaixar a si mesmo (A6)', async () => {
    const inativar = await comoAdmin.patch(`${API}/usuarios/${admin.id}`).send({ ativo: false });
    expect(inativar.body.erro.codigo).toBe('AUTO_INATIVACAO');
    const rebaixar = await comoAdmin
      .patch(`${API}/usuarios/${admin.id}`)
      .send({ papel: 'GERENTE' });
    expect(rebaixar.body.erro.codigo).toBe('AUTO_REBAIXAMENTO');
  });

  it('dois admins rebaixando um ao outro ao mesmo tempo: a empresa nunca fica sem admin', async () => {
    const emp = await criarEmpresa(amb.banco, { nome: 'Concorrência', lojas: ['C01'] });
    const a = await criarUsuario(amb.banco, { empresaId: emp.empresaId, papel: 'ADMIN' });
    const b = await criarUsuario(amb.banco, { empresaId: emp.empresaId, papel: 'ADMIN' });
    const [comoA, comoB] = await Promise.all([amb.logar(a.email), amb.logar(b.email)]);

    const corpo = { papel: 'GERENTE', lojaIds: emp.lojaIds };
    const respostas = await Promise.all([
      comoA.patch(`${API}/usuarios/${b.id}`).send(corpo),
      comoB.patch(`${API}/usuarios/${a.id}`).send(corpo),
    ]);
    expect(respostas.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(respostas.find((r) => r.status === 422)!.body.erro.codigo).toBe('ULTIMO_ADMIN');

    const admins = await amb.banco
      .select()
      .from(usuarios)
      .where(and(eq(usuarios.empresaId, emp.empresaId), eq(usuarios.papel, 'ADMIN')));
    expect(admins).toHaveLength(1);
  });

  it('inativar usuário derruba as sessões dele na hora (A5)', async () => {
    const u = await criarUsuario(amb.banco, {
      empresaId: empresa.empresaId,
      papel: 'VENDEDOR',
      lojaIds: [empresa.lojaIds[0]!],
    });
    const agente = await amb.logar(u.email);
    await comoAdmin.patch(`${API}/usuarios/${u.id}`).send({ ativo: false }).expect(200);
    expect((await agente.get(`${API}/auth/sessao`)).status).toBe(401);
  });

  it('redefinir senha encerra sessões e a nova senha funciona', async () => {
    const u = await criarUsuario(amb.banco, {
      empresaId: empresa.empresaId,
      papel: 'VENDEDOR',
      lojaIds: [empresa.lojaIds[0]!],
    });
    const agente = await amb.logar(u.email);
    await comoAdmin
      .post(`${API}/usuarios/${u.id}/redefinir-senha`)
      .send({ novaSenha: 'temporaria-123' })
      .expect(204);
    expect((await agente.get(`${API}/auth/sessao`)).status).toBe(401);
    await expect(amb.logar(u.email, 'temporaria-123')).resolves.toBeDefined();
  });
});

describe('isolamento entre empresas (A2)', () => {
  it('admin de outra empresa não enxerga nem altera usuários desta', async () => {
    const outra = await criarEmpresa(amb.banco, { nome: 'Concorrente', lojas: ['Z01'] });
    const adminOutra = await criarUsuario(amb.banco, {
      empresaId: outra.empresaId,
      papel: 'ADMIN',
    });
    const comoOutro = await amb.logar(adminOutra.email);

    expect((await comoOutro.get(`${API}/usuarios/${admin.id}`)).status).toBe(404);
    expect(
      (await comoOutro.patch(`${API}/usuarios/${admin.id}`).send({ nome: 'Invasor' })).status,
    ).toBe(404);
    expect(
      (
        await comoOutro
          .post(`${API}/usuarios/${admin.id}/redefinir-senha`)
          .send({ novaSenha: 'xxxxxxxx1' })
      ).status,
    ).toBe(404);

    const lista = await comoOutro.get(`${API}/usuarios`);
    expect(lista.body.itens.map((u: { id: string }) => u.id)).toEqual([adminOutra.id]);
  });
});

describe('listagem', () => {
  it('filtra por papel e trata % da busca como texto, não curinga', async () => {
    await comoAdmin
      .post(`${API}/usuarios`)
      .send(novoVendedor({ nome: 'Desconto 100% Teste' }))
      .expect(201);
    const porPercentual = await comoAdmin.get(`${API}/usuarios`).query({ busca: '100%' });
    expect(porPercentual.body.itens.map((u: { nome: string }) => u.nome)).toEqual([
      'Desconto 100% Teste',
    ]);

    const admins = await comoAdmin.get(`${API}/usuarios`).query({ papel: 'ADMIN', porPagina: 50 });
    expect(admins.body.itens.every((u: { papel: string }) => u.papel === 'ADMIN')).toBe(true);
  });

  it('id malformado responde 400', async () => {
    const r = await comoAdmin.get(`${API}/usuarios/123`);
    expect(r.status).toBe(400);
  });
});
