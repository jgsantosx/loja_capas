import { CONFIGURACOES_PADRAO } from '@loja/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditoria } from '../src/db/schema/index.js';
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
let comoAdmin: Agente;
let comoGerente: Agente;

beforeAll(async () => {
  amb = await criarAmbiente();
  empresa = await criarEmpresa(amb.banco, { lojas: ['L01', 'L02'] });
  const admin = await criarUsuario(amb.banco, { empresaId: empresa.empresaId, papel: 'ADMIN' });
  const gerente = await criarUsuario(amb.banco, {
    empresaId: empresa.empresaId,
    papel: 'GERENTE',
    lojaIds: [empresa.lojaIds[0]!],
  });
  comoAdmin = await amb.logar(admin.email);
  comoGerente = await amb.logar(gerente.email);
});
afterAll(() => amb.fechar());

describe('empresa e configurações', () => {
  it('traz as configurações padrão (vendedor até 10% de desconto)', async () => {
    const r = await comoGerente.get(`${API}/empresa`);
    expect(r.status).toBe(200);
    expect(r.body.configuracoes).toEqual(CONFIGURACOES_PADRAO);
    expect(r.body.configuracoes.descontoMaximoVendedorPct).toBe(10);
  });

  it('só o admin altera; a atualização é parcial e auditada', async () => {
    expect(
      (
        await comoGerente
          .patch(`${API}/empresa`)
          .send({ configuracoes: { descontoMaximoVendedorPct: 50 } })
      ).status,
    ).toBe(403);

    const r = await comoAdmin
      .patch(`${API}/empresa`)
      .send({ configuracoes: { descontoMaximoVendedorPct: 15 } });
    expect(r.status).toBe(200);
    expect(r.body.configuracoes).toEqual({
      ...CONFIGURACOES_PADRAO,
      descontoMaximoVendedorPct: 15,
    });

    // Segunda alteração parcial não apaga a primeira.
    const r2 = await comoAdmin
      .patch(`${API}/empresa`)
      .send({ configuracoes: { diasCoberturaReposicao: 45 } });
    expect(r2.body.configuracoes).toMatchObject({
      descontoMaximoVendedorPct: 15,
      diasCoberturaReposicao: 45,
    });

    const registros = await amb.banco
      .select()
      .from(auditoria)
      .where(eq(auditoria.entidade, 'empresa'));
    expect(registros.map((x) => x.depois)).toEqual(
      expect.arrayContaining([{ descontoMaximoVendedorPct: 15 }, { diasCoberturaReposicao: 45 }]),
    );
  });

  it('valida e normaliza o documento (CNPJ alfanumérico aceito)', async () => {
    const invalido = await comoAdmin
      .patch(`${API}/empresa`)
      .send({ documento: '11.222.333/0001-00' });
    expect(invalido.status).toBe(400);
    expect(invalido.body.erro.detalhes[0]).toEqual({
      campo: 'documento',
      mensagem: 'CPF ou CNPJ inválido',
    });

    const ok = await comoAdmin.patch(`${API}/empresa`).send({ documento: '12.ABC.345/01DE-35' });
    expect(ok.body.documento).toBe('12ABC34501DE35');
  });

  it('recusa configuração fora da faixa', async () => {
    const r = await comoAdmin
      .patch(`${API}/empresa`)
      .send({ configuracoes: { descontoMaximoVendedorPct: 150 } });
    expect(r.status).toBe(400);
    expect(r.body.erro.detalhes[0].mensagem).toBe('Deve ser menor ou igual a 100');
  });
});

describe('lojas', () => {
  it('admin cria loja com código normalizado; código repetido responde 409', async () => {
    const r = await comoAdmin
      .post(`${API}/lojas`)
      .send({ nome: 'Shopping Centro', codigo: 'shop-1' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ nome: 'Shopping Centro', codigo: 'SHOP-1', ativo: true });

    const dup = await comoAdmin.post(`${API}/lojas`).send({ nome: 'Outra', codigo: 'SHOP-1' });
    expect(dup.status).toBe(409);
    expect(dup.body.erro.mensagem).toBe('Já existe uma loja com este código.');
  });

  it('gerente não cria loja e só lista as lojas em que opera', async () => {
    expect((await comoGerente.post(`${API}/lojas`).send({ nome: 'X', codigo: 'X' })).status).toBe(
      403,
    );
    const r = await comoGerente.get(`${API}/lojas`);
    expect(r.body.map((l: { id: string }) => l.id)).toEqual([empresa.lojaIds[0]]);
  });

  it('não permite inativar a última loja ativa (A7)', async () => {
    const emp = await criarEmpresa(amb.banco, { nome: 'Loja única', lojas: ['U01'] });
    const adm = await criarUsuario(amb.banco, { empresaId: emp.empresaId, papel: 'ADMIN' });
    const agente = await amb.logar(adm.email);
    const r = await agente.patch(`${API}/lojas/${emp.lojaIds[0]}`).send({ ativo: false });
    expect(r.status).toBe(422);
    expect(r.body.erro.codigo).toBe('ULTIMA_LOJA_ATIVA');
  });

  it('loja inativada deixa de ser a loja ativa das sessões', async () => {
    const emp = await criarEmpresa(amb.banco, { nome: 'Duas lojas', lojas: ['A01', 'A02'] });
    const adm = await criarUsuario(amb.banco, { empresaId: emp.empresaId, papel: 'ADMIN' });
    const agente = await amb.logar(adm.email);
    await agente.put(`${API}/auth/sessao/loja`).send({ lojaId: emp.lojaIds[1] }).expect(200);

    await agente.patch(`${API}/lojas/${emp.lojaIds[1]}`).send({ ativo: false }).expect(200);
    const sessao = await agente.get(`${API}/auth/sessao`);
    expect(sessao.body.lojaAtiva).toBeNull();
    expect(sessao.body.lojas.map((l: { id: string }) => l.id)).toEqual([emp.lojaIds[0]]);
  });

  it('loja de outra empresa responde 404', async () => {
    const outra = await criarEmpresa(amb.banco, { nome: 'Outra', lojas: ['O01'] });
    const r = await comoAdmin.patch(`${API}/lojas/${outra.lojaIds[0]}`).send({ nome: 'Tomada' });
    expect(r.status).toBe(404);
  });
});

describe('auditoria', () => {
  it('a tabela é somente-inserção: o banco recusa UPDATE, DELETE e TRUNCATE', async () => {
    const tentativas = [
      sql`update auditoria set acao = 'X'`,
      sql`delete from auditoria`,
      sql`truncate auditoria`,
    ];
    for (const comando of tentativas) {
      await expect(amb.banco.execute(comando)).rejects.toMatchObject({
        cause: expect.objectContaining({ code: 'P0H01' }),
      });
    }
  });

  it('consulta filtrada para gerente; vendedor sem acesso', async () => {
    const r = await comoGerente
      .get(`${API}/auditoria`)
      .query({ entidade: 'empresa', porPagina: 5 });
    expect(r.status).toBe(200);
    expect(r.body.itens.length).toBeGreaterThan(0);
    expect(r.body.itens.every((i: { entidade: string }) => i.entidade === 'empresa')).toBe(true);
    expect(r.body.itens[0].usuario).toMatchObject({ nome: expect.any(String) });

    const vendedor = await criarUsuario(amb.banco, {
      empresaId: empresa.empresaId,
      papel: 'VENDEDOR',
      lojaIds: [empresa.lojaIds[0]!],
    });
    const comoVendedor = await amb.logar(vendedor.email);
    expect((await comoVendedor.get(`${API}/auditoria`)).status).toBe(403);
  });

  it('não mostra registros de outra empresa', async () => {
    const outra = await criarEmpresa(amb.banco, { nome: 'Outra empresa', lojas: ['Q01'] });
    const adm = await criarUsuario(amb.banco, { empresaId: outra.empresaId, papel: 'ADMIN' });
    const agente = await amb.logar(adm.email);
    const r = await agente.get(`${API}/auditoria`).query({ porPagina: 100 });
    const usuariosVistos = new Set(
      r.body.itens.map((i: { usuario: { id: string } | null }) => i.usuario?.id),
    );
    expect([...usuariosVistos]).toEqual([adm.id]);
  });
});
