import { and, eq } from 'drizzle-orm';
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
let comoGerente: Agente;
let comoVendedor: Agente;
let comoOutraEmpresa: Agente;

const CNPJ_ALFANUMERICO = '12.ABC.345/01DE-35';
const CPF = '529.982.247-25';

beforeAll(async () => {
  amb = await criarAmbiente();
  empresa = await criarEmpresa(amb.banco);
  const gerente = await criarUsuario(amb.banco, {
    empresaId: empresa.empresaId,
    papel: 'GERENTE',
    lojaIds: empresa.lojaIds,
  });
  const vendedor = await criarUsuario(amb.banco, {
    empresaId: empresa.empresaId,
    papel: 'VENDEDOR',
    lojaIds: empresa.lojaIds,
  });
  const outra = await criarEmpresa(amb.banco, { nome: 'Outra' });
  const admOutra = await criarUsuario(amb.banco, { empresaId: outra.empresaId, papel: 'ADMIN' });
  comoGerente = await amb.logar(gerente.email);
  comoVendedor = await amb.logar(vendedor.email);
  comoOutraEmpresa = await amb.logar(admOutra.email);
});
afterAll(() => amb.fechar());

describe('fornecedores', () => {
  it('cadastro mínimo: só a razão social', async () => {
    const r = await comoGerente.post(`${API}/fornecedores`).send({ razaoSocial: 'Feira da 25' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      razaoSocial: 'Feira da 25',
      documento: null,
      tipoDocumento: null,
      ativo: true,
    });
  });

  it('normaliza documento, telefone, CEP e e-mail; deriva o tipo do documento', async () => {
    const r = await comoGerente.post(`${API}/fornecedores`).send({
      razaoSocial: 'Distribuidora Paulista de Acessórios Ltda',
      nomeFantasia: 'DPA Capas',
      documento: CNPJ_ALFANUMERICO,
      telefone: '+55 (11) 3333-4444',
      whatsapp: '(11) 98765-4321',
      email: ' Vendas@DPA.com.br ',
      cep: '01310-100',
      cidade: 'São Paulo',
      uf: 'SP',
      complemento: '',
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      documento: '12ABC34501DE35',
      tipoDocumento: 'CNPJ',
      telefone: '1133334444',
      whatsapp: '11987654321',
      email: 'vendas@dpa.com.br',
      cep: '01310100',
      complemento: null,
    });

    const pf = await comoGerente
      .post(`${API}/fornecedores`)
      .send({ razaoSocial: 'João Revendedor', documento: CPF });
    expect(pf.body).toMatchObject({ documento: '52998224725', tipoDocumento: 'CPF' });
  });

  it('valida campos com mensagens em português', async () => {
    const r = await comoGerente.post(`${API}/fornecedores`).send({
      razaoSocial: 'X',
      documento: '111.111.111-11',
      telefone: '1234',
      uf: 'XX',
      inventado: true,
    });
    expect(r.status).toBe(400);
    const campos = r.body.erro.detalhes.map((d: { campo: string }) => d.campo);
    expect(campos).toEqual(expect.arrayContaining(['razaoSocial', 'documento', 'telefone', 'uf']));
  });

  it('não repete CPF/CNPJ na mesma empresa, mas outra empresa pode ter o mesmo fornecedor', async () => {
    const dup = await comoGerente
      .post(`${API}/fornecedores`)
      .send({ razaoSocial: 'Outra razão', documento: '12ABC34501DE35' });
    expect(dup.status).toBe(409);
    expect(dup.body.erro.mensagem).toBe('Já existe um fornecedor com este CPF/CNPJ.');

    const outra = await comoOutraEmpresa
      .post(`${API}/fornecedores`)
      .send({ razaoSocial: 'Distribuidora Paulista', documento: CNPJ_ALFANUMERICO });
    expect(outra.status).toBe(201);
  });

  it('busca por nome/cidade sem acento e por documento com ou sem pontuação', async () => {
    const buscar = async (busca: string) =>
      (await comoGerente.get(`${API}/fornecedores`).query({ busca })).body.itens.map(
        (f: { razaoSocial: string }) => f.razaoSocial,
      );
    expect(await buscar('sao paulo')).toEqual(['Distribuidora Paulista de Acessórios Ltda']);
    expect(await buscar('dpa')).toEqual(['Distribuidora Paulista de Acessórios Ltda']);
    expect(await buscar('12.abc.345')).toEqual(['Distribuidora Paulista de Acessórios Ltda']);
    expect(await buscar('529.982')).toEqual(['João Revendedor']);
    expect(await buscar('joao')).toEqual(['João Revendedor']);

    const todos = await comoGerente.get(`${API}/fornecedores`);
    expect(todos.body.total).toBe(3);
    expect(todos.body.itens.map((f: { razaoSocial: string }) => f.razaoSocial)).toEqual([
      'Distribuidora Paulista de Acessórios Ltda',
      'Feira da 25',
      'João Revendedor',
    ]);
  });

  it('altera, limpa campos com string vazia e inativa; audita só o que mudou', async () => {
    const [alvo] = (await comoGerente.get(`${API}/fornecedores`).query({ busca: 'dpa' })).body
      .itens;
    const r = await comoGerente
      .patch(`${API}/fornecedores/${alvo.id}`)
      .send({ nomeFantasia: '', telefone: '(11) 2222-3333', ativo: false });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ nomeFantasia: null, telefone: '1122223333', ativo: false });

    const [registro] = await amb.banco
      .select()
      .from(auditoria)
      .where(and(eq(auditoria.entidadeId, alvo.id), eq(auditoria.acao, 'ATUALIZAR')));
    expect(registro!.antes).toEqual({
      nomeFantasia: 'DPA Capas',
      telefone: '1133334444',
      ativo: true,
    });
    expect(registro!.depois).toEqual({ nomeFantasia: null, telefone: '1122223333', ativo: false });

    const ativos = await comoGerente.get(`${API}/fornecedores`).query({ ativo: 'true' });
    expect(ativos.body.total).toBe(2);
  });

  it('isola empresas e exige permissão de cadastro', async () => {
    const [alvo] = (await comoGerente.get(`${API}/fornecedores`)).body.itens;
    expect((await comoOutraEmpresa.get(`${API}/fornecedores/${alvo.id}`)).status).toBe(404);
    expect(
      (await comoOutraEmpresa.patch(`${API}/fornecedores/${alvo.id}`).send({ ativo: true })).status,
    ).toBe(404);
    expect((await comoOutraEmpresa.get(`${API}/fornecedores`)).body.total).toBe(1);

    expect((await comoVendedor.get(`${API}/fornecedores`)).status).toBe(403);
    expect(
      (await comoVendedor.post(`${API}/fornecedores`).send({ razaoSocial: 'Teste' })).status,
    ).toBe(403);
  });
});
