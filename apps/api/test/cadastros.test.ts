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

interface Categoria {
  id: string;
  nome: string;
  ativo: boolean;
  exigeCompatibilidade: boolean;
  usaCor: boolean;
  tipos: { id: string; nome: string; ativo: boolean }[];
}

async function categorias(agente: Agente, consulta: Record<string, unknown> = {}) {
  const r = await agente.get(`${API}/categorias`).query(consulta);
  expect(r.status).toBe(200);
  return r.body as Categoria[];
}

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

describe('cadastros iniciais da empresa', () => {
  it('empresa nova já vem com categorias e tipos, cores e materiais', async () => {
    const arvore = await categorias(comoVendedor);
    expect(arvore).toHaveLength(9);
    const capinhas = arvore.find((c) => c.nome === 'Capinhas')!;
    expect(capinhas).toMatchObject({ exigeCompatibilidade: true, usaCor: true });
    expect(capinhas.tipos.map((t) => t.nome)).toContain('Anti Impacto');
    const peliculas = arvore.find((c) => c.nome === 'Películas')!;
    expect(peliculas).toMatchObject({ exigeCompatibilidade: true, usaCor: false });

    const cores = (await comoVendedor.get(`${API}/cores`)).body;
    expect(cores.find((c: { nome: string }) => c.nome === 'Preto')).toMatchObject({
      hex: '#000000',
    });
    expect(cores.find((c: { nome: string }) => c.nome === 'Transparente')).toMatchObject({
      hex: null,
    });
    expect((await comoVendedor.get(`${API}/materiais`)).body.length).toBeGreaterThan(5);
    expect((await comoVendedor.get(`${API}/marcas`)).body).toEqual([]);
  });
});

describe('categorias e tipos', () => {
  it('cria categoria e tipos; o mesmo nome de tipo pode existir em categorias diferentes', async () => {
    const criada = await comoGerente
      .post(`${API}/categorias`)
      .send({ nome: 'Smartwatch', exigeCompatibilidade: true });
    expect(criada.status).toBe(201);
    expect(criada.body).toMatchObject({ exigeCompatibilidade: true, usaCor: true, tipos: [] });

    const comTipo = await comoGerente
      .post(`${API}/categorias/${criada.body.id}/tipos`)
      .send({ nome: 'Pulseira' });
    expect(comTipo.status).toBe(201);
    expect(comTipo.body.tipos.map((t: { nome: string }) => t.nome)).toEqual(['Pulseira']);

    // "Veicular" já existe em Carregadores e em Suportes (cadastros iniciais).
    const veiculares = (await categorias(comoGerente)).filter((c) =>
      c.tipos.some((t) => t.nome === 'Veicular'),
    );
    expect(veiculares.map((c) => c.nome).sort()).toEqual(['Carregadores', 'Suportes']);
  });

  it('não duplica categoria nem tipo na mesma categoria (sem diferenciar acento/maiúscula)', async () => {
    const r = await comoGerente.post(`${API}/categorias`).send({ nome: 'PELICULAS' });
    expect(r.status).toBe(409);
    expect(r.body.erro.mensagem).toBe('Já existe uma categoria com este nome.');

    const capinhas = (await categorias(comoGerente)).find((c) => c.nome === 'Capinhas')!;
    const tipo = await comoGerente
      .post(`${API}/categorias/${capinhas.id}/tipos`)
      .send({ nome: 'anti  impacto' });
    expect(tipo.status).toBe(409);
    expect(tipo.body.erro.mensagem).toBe('Já existe um tipo com este nome nesta categoria.');
  });

  it('tem só dois níveis e a configuração fica na categoria', async () => {
    const capinhas = (await categorias(comoGerente)).find((c) => c.nome === 'Capinhas')!;
    const tipo = capinhas.tipos[0]!;
    const subtipo = await comoGerente
      .post(`${API}/categorias/${tipo.id}/tipos`)
      .send({ nome: 'Sub' });
    expect(subtipo.status).toBe(422);
    expect(subtipo.body.erro.codigo).toBe('NIVEL_MAXIMO');

    const flag = await comoGerente.patch(`${API}/categorias/${tipo.id}`).send({ usaCor: false });
    expect(flag.status).toBe(422);
    expect(flag.body.erro.codigo).toBe('CONFIGURACAO_NA_CATEGORIA');
  });

  it('renomear/inativar tipo devolve a categoria inteira; filtros ativo=true/false', async () => {
    const cabos = (await categorias(comoGerente)).find((c) => c.nome === 'Cabos')!;
    const tipo = cabos.tipos.find((t) => t.nome === 'Cabo Reforçado')!;
    const r = await comoGerente
      .patch(`${API}/categorias/${tipo.id}`)
      .send({ nome: 'Cabo Reforçado Nylon', ativo: false });
    expect(r.status).toBe(200);
    expect(r.body.id).toBe(cabos.id);
    expect(r.body.tipos.find((t: { id: string }) => t.id === tipo.id)).toMatchObject({
      nome: 'Cabo Reforçado Nylon',
      ativo: false,
    });

    const outros = (await categorias(comoGerente)).find((c) => c.nome === 'Outros Acessórios')!;
    await comoGerente.patch(`${API}/categorias/${outros.id}`).send({ ativo: false }).expect(200);

    const ativas = await categorias(comoGerente, { ativo: true });
    expect(ativas.find((c) => c.id === outros.id)).toBeUndefined();
    expect(ativas.find((c) => c.id === cabos.id)!.tipos.map((t) => t.nome)).toEqual([
      'Cabo de Dados',
    ]);

    const inativas = await categorias(comoGerente, { ativo: false });
    expect(inativas.map((c) => c.nome).sort()).toEqual(['Cabos', 'Outros Acessórios']);
    expect(inativas.find((c) => c.id === cabos.id)!.tipos.map((t) => t.nome)).toEqual([
      'Cabo Reforçado Nylon',
    ]);
  });

  it('cada empresa vê só as suas categorias', async () => {
    const minhas = await categorias(comoGerente);
    const smartwatch = minhas.find((c) => c.nome === 'Smartwatch')!;
    expect((await categorias(comoOutraEmpresa)).some((c) => c.nome === 'Smartwatch')).toBe(false);
    const r = await comoOutraEmpresa
      .post(`${API}/categorias/${smartwatch.id}/tipos`)
      .send({ nome: 'Invasão' });
    expect(r.status).toBe(404);
  });
});

describe('marcas de acessório, cores e materiais', () => {
  it('cor: nome único sem diferenciar acento/maiúscula; hex normalizado', async () => {
    for (const nome of ['PRETO', 'Préto', ' preto ']) {
      const r = await comoGerente.post(`${API}/cores`).send({ nome });
      expect(r.status, nome).toBe(409);
      expect(r.body.erro.mensagem).toBe('Já existe uma cor com este nome.');
    }
    const nova = await comoGerente
      .post(`${API}/cores`)
      .send({ nome: 'Verde Água', hex: '#7fffd4' });
    expect(nova.status).toBe(201);
    expect(nova.body).toMatchObject({ nome: 'Verde Água', hex: '#7FFFD4', ativo: true });

    const invalida = await comoGerente.post(`${API}/cores`).send({ nome: 'Neon', hex: 'verde' });
    expect(invalida.status).toBe(400);
    expect(invalida.body.erro.detalhes[0]).toMatchObject({ campo: 'hex' });

    const semHex = await comoGerente.patch(`${API}/cores/${nova.body.id}`).send({ hex: null });
    expect(semHex.body.hex).toBeNull();
  });

  it('marca de acessório: cria, busca sem acento, renomeia, inativa e registra auditoria', async () => {
    const criada = await comoGerente.post(`${API}/marcas`).send({ nome: 'Kingo Acessórios' });
    expect(criada.status).toBe(201);
    expect(criada.body).toEqual({ id: expect.any(String), nome: 'Kingo Acessórios', ativo: true });
    await comoGerente.post(`${API}/marcas`).send({ nome: 'Hrebos' }).expect(201);

    const busca = await comoVendedor.get(`${API}/marcas`).query({ busca: 'acessorios' });
    expect(busca.body.map((m: { nome: string }) => m.nome)).toEqual(['Kingo Acessórios']);

    const alterada = await comoGerente
      .patch(`${API}/marcas/${criada.body.id}`)
      .send({ nome: 'Kingo', ativo: false });
    expect(alterada.body).toMatchObject({ nome: 'Kingo', ativo: false });
    const ativas = await comoVendedor.get(`${API}/marcas`).query({ ativo: 'true' });
    expect(ativas.body.map((m: { nome: string }) => m.nome)).toEqual(['Hrebos']);

    const registros = await amb.banco
      .select()
      .from(auditoria)
      .where(and(eq(auditoria.entidade, 'marca'), eq(auditoria.entidadeId, criada.body.id)));
    expect(registros.map((r) => r.acao).sort()).toEqual(['ATUALIZAR', 'CRIAR']);
    const atualizacao = registros.find((r) => r.acao === 'ATUALIZAR')!;
    expect(atualizacao.antes).toEqual({ nome: 'Kingo Acessórios', ativo: true });
    expect(atualizacao.depois).toEqual({ nome: 'Kingo', ativo: false });
  });

  it('material: o mesmo nome pode existir em empresas diferentes', async () => {
    await comoGerente.post(`${API}/materiais`).send({ nome: 'Fibra de Carbono' }).expect(201);
    await comoOutraEmpresa.post(`${API}/materiais`).send({ nome: 'Fibra de Carbono' }).expect(201);
    const dup = await comoGerente.post(`${API}/materiais`).send({ nome: 'fibra de carbono' });
    expect(dup.status).toBe(409);
  });

  it('não altera item de outra empresa', async () => {
    const [cor] = (await comoGerente.get(`${API}/cores`)).body;
    const r = await comoOutraEmpresa.patch(`${API}/cores/${cor.id}`).send({ nome: 'Hackeada' });
    expect(r.status).toBe(404);
  });

  it('vendedor consulta, mas não cadastra nem altera', async () => {
    for (const rota of ['categorias', 'marcas', 'cores', 'materiais']) {
      expect((await comoVendedor.get(`${API}/${rota}`)).status, rota).toBe(200);
      expect((await comoVendedor.post(`${API}/${rota}`).send({ nome: 'X' })).status, rota).toBe(
        403,
      );
    }
  });
});
