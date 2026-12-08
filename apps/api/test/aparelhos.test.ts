import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sincronizarCatalogoAparelhos } from '../src/db/catalogo.js';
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

interface Modelo {
  id: string;
  nome: string;
  marca: { id: string; nome: string };
  conector: { nome: string } | null;
  padrao: boolean;
  apelidos: { id: string; apelido: string; padrao: boolean }[];
}

const nomes = (r: { body: { itens: Modelo[] } }) => r.body.itens.map((m) => m.nome);

async function buscar(agente: Agente, consulta: Record<string, unknown>) {
  const r = await agente.get(`${API}/aparelhos/modelos`).query({ porPagina: 100, ...consulta });
  expect(r.status).toBe(200);
  return r;
}

async function idDaMarca(agente: Agente, nome: string): Promise<string> {
  const r = await agente.get(`${API}/aparelhos/marcas`).query({ busca: nome });
  return r.body.find((m: { nome: string }) => m.nome === nome).id;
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
  comoGerente = await amb.logar(gerente.email);
  comoVendedor = await amb.logar(vendedor.email);
});
afterAll(() => amb.fechar());

describe('catálogo padrão', () => {
  it('traz conectores e marcas padrão para qualquer empresa', async () => {
    const conectores = await comoVendedor.get(`${API}/aparelhos/conectores`);
    expect(conectores.body.map((c: { nome: string }) => c.nome)).toEqual([
      'Lightning',
      'Micro-USB',
      'USB-C',
    ]);
    const marcas = await comoVendedor.get(`${API}/aparelhos/marcas`);
    expect(marcas.body.map((m: { nome: string }) => m.nome)).toEqual(
      expect.arrayContaining(['Apple', 'Samsung', 'Motorola', 'Xiaomi']),
    );
    expect(marcas.body.every((m: { padrao: boolean }) => m.padrao)).toBe(true);
  });

  it('a sincronização é idempotente', async () => {
    const antes = (await buscar(comoVendedor, {})).body.total;
    await amb.banco.transaction((tx) => sincronizarCatalogoAparelhos(tx));
    const depois = (await buscar(comoVendedor, {})).body.total;
    expect(depois).toBe(antes);
  });

  it('itens padrão não podem ser alterados pela loja', async () => {
    const apple = await idDaMarca(comoGerente, 'Apple');
    const r = await comoGerente.patch(`${API}/aparelhos/marcas/${apple}`).send({ nome: 'Maçã' });
    expect(r.status).toBe(422);
    expect(r.body.erro.codigo).toBe('CATALOGO_PADRAO');

    const [iphone] = (await buscar(comoGerente, { busca: 'iphone 15 pro max' })).body.itens;
    const m = await comoGerente.patch(`${API}/aparelhos/modelos/${iphone.id}`).send({ ano: 2020 });
    expect(m.body.erro.codigo).toBe('CATALOGO_PADRAO');
  });
});

describe('busca de modelos', () => {
  it('"iphone 15" traz a linha 15 inteira, com o modelo exato primeiro, e nada da linha 14', async () => {
    const r = await buscar(comoVendedor, { busca: 'iphone 15' });
    expect(nomes(r)).toEqual(['iPhone 15', 'iPhone 15 Pro', 'iPhone 15 Plus', 'iPhone 15 Pro Max']);
  });

  it('ignora maiúsculas, acentos e espaços', async () => {
    expect(nomes(await buscar(comoVendedor, { busca: 'IPHONE15PROMAX' }))).toEqual([
      'iPhone 15 Pro Max',
    ]);
    expect(nomes(await buscar(comoVendedor, { busca: 'iphone se 2ª geração' }))).toEqual([
      'iPhone SE (2ª geração)',
    ]);
  });

  it('combina marca e modelo ("samsung a15") e acha por apelido ("s24u", "iphone se 2020")', async () => {
    expect(nomes(await buscar(comoVendedor, { busca: 'samsung a15' }))).toEqual(['Galaxy A15']);
    expect(nomes(await buscar(comoVendedor, { busca: 's24u' }))).toEqual(['Galaxy S24 Ultra']);
    expect(nomes(await buscar(comoVendedor, { busca: 'iphone se 2020' }))).toEqual([
      'iPhone SE (2ª geração)',
    ]);
  });

  it('trata % e _ como texto', async () => {
    expect((await buscar(comoVendedor, { busca: '%' })).body.total).toBe(0);
  });

  it('filtra por marca e por conector (USB-C na Apple = iPhone 15 em diante)', async () => {
    const conectores = (await comoVendedor.get(`${API}/aparelhos/conectores`)).body;
    const usbc = conectores.find((c: { nome: string }) => c.nome === 'USB-C').id;
    const apple = await idDaMarca(comoVendedor, 'Apple');
    const r = await buscar(comoVendedor, { marcaAparelhoId: apple, conectorId: usbc });
    expect(r.body.total).toBe(13);
    expect(nomes(r).every((n) => /iPhone (1[5-7]|Air)/.test(n))).toBe(true);
  });

  it('pagina com total correto', async () => {
    const r = await comoVendedor
      .get(`${API}/aparelhos/modelos`)
      .query({ busca: 'galaxy', porPagina: 5, pagina: 2 });
    expect(r.body.itens).toHaveLength(5);
    expect(r.body.total).toBeGreaterThan(40);
    expect(r.body.pagina).toBe(2);
  });
});

describe('modelos e marcas próprios da loja', () => {
  it('vendedor consulta, mas não cadastra (403)', async () => {
    const samsung = await idDaMarca(comoVendedor, 'Samsung');
    const r = await comoVendedor
      .post(`${API}/aparelhos/modelos`)
      .send({ marcaAparelhoId: samsung, nome: 'Galaxy A15 5G' });
    expect(r.status).toBe(403);
  });

  it('gerente cadastra variação 4G/5G sob marca padrão, com apelidos', async () => {
    const samsung = await idDaMarca(comoGerente, 'Samsung');
    const conectores = (await comoGerente.get(`${API}/aparelhos/conectores`)).body;
    const usbc = conectores.find((c: { nome: string }) => c.nome === 'USB-C').id;
    const r = await comoGerente.post(`${API}/aparelhos/modelos`).send({
      marcaAparelhoId: samsung,
      nome: 'Galaxy A15 5G',
      conectorId: usbc,
      ano: 2024,
      apelidos: ['A155', 'a155'],
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      nome: 'Galaxy A15 5G',
      padrao: false,
      marca: { nome: 'Samsung' },
      conector: { nome: 'USB-C' },
    });
    // Apelidos repetidos (sem diferenciar maiúsculas) viram um só.
    expect(r.body.apelidos.map((a: { apelido: string }) => a.apelido)).toEqual(['A155']);
    expect(nomes(await buscar(comoGerente, { busca: 'a155' }))).toEqual(['Galaxy A15 5G']);
  });

  it('não deixa duplicar nome do catálogo padrão nem da própria loja', async () => {
    const apple = await idDaMarca(comoGerente, 'Apple');
    const igualPadrao = await comoGerente
      .post(`${API}/aparelhos/modelos`)
      .send({ marcaAparelhoId: apple, nome: '  IPHONE   15 ' });
    expect(igualPadrao.status).toBe(409);
    expect(igualPadrao.body.erro.mensagem).toBe('Já existe um modelo com este nome nesta marca.');

    const marcaRepetida = await comoGerente
      .post(`${API}/aparelhos/marcas`)
      .send({ nome: 'samsung' });
    expect(marcaRepetida.status).toBe(409);

    await comoGerente.post(`${API}/aparelhos/marcas`).send({ nome: 'Realme' }).expect(201);
    const propriaRepetida = await comoGerente
      .post(`${API}/aparelhos/marcas`)
      .send({ nome: 'REALME' });
    expect(propriaRepetida.status).toBe(409);
    expect(propriaRepetida.body.erro.mensagem).toBe(
      'Já existe uma marca de aparelho com este nome.',
    );
  });

  it('modelo próprio pode ser alterado e inativado; marca inativa não recebe modelos', async () => {
    const marca = (await comoGerente.post(`${API}/aparelhos/marcas`).send({ nome: 'Infinix' }))
      .body;
    const modelo = (
      await comoGerente
        .post(`${API}/aparelhos/modelos`)
        .send({ marcaAparelhoId: marca.id, nome: 'Hot 40i' })
    ).body;
    const alterado = await comoGerente
      .patch(`${API}/aparelhos/modelos/${modelo.id}`)
      .send({ ano: 2024, ativo: false });
    expect(alterado.body).toMatchObject({ ano: 2024, ativo: false });

    await comoGerente
      .patch(`${API}/aparelhos/marcas/${marca.id}`)
      .send({ ativo: false })
      .expect(200);
    const r = await comoGerente
      .post(`${API}/aparelhos/modelos`)
      .send({ marcaAparelhoId: marca.id, nome: 'Note 40' });
    expect(r.body.erro.codigo).toBe('MARCA_APARELHO_INATIVA');
  });

  it('apelidos da loja em modelo padrão: aparecem na busca só para a própria empresa', async () => {
    const [modelo] = (await buscar(comoGerente, { busca: 'iphone 13 pro max' })).body.itens;
    const r = await comoGerente
      .post(`${API}/aparelhos/modelos/${modelo.id}/apelidos`)
      .send({ apelido: '13 PM' });
    expect(r.status).toBe(201);
    const apelido = r.body.apelidos.find((a: { apelido: string }) => a.apelido === '13 PM');
    expect(apelido.padrao).toBe(false);
    expect(nomes(await buscar(comoGerente, { busca: '13pm' }))).toEqual(['iPhone 13 Pro Max']);

    const repetido = await comoGerente
      .post(`${API}/aparelhos/modelos/${modelo.id}/apelidos`)
      .send({ apelido: '13 pm' });
    expect(repetido.status).toBe(409);

    // Outra empresa não vê o apelido nem o modelo próprio desta.
    const outra = await criarEmpresa(amb.banco, { nome: 'Outra', lojas: ['O01'] });
    const admOutra = await criarUsuario(amb.banco, { empresaId: outra.empresaId, papel: 'ADMIN' });
    const comoOutra = await amb.logar(admOutra.email);
    expect((await buscar(comoOutra, { busca: '13pm' })).body.total).toBe(0);
    expect((await buscar(comoOutra, { busca: 'galaxy a15 5g' })).body.total).toBe(0);

    await comoGerente
      .delete(`${API}/aparelhos/modelos/${modelo.id}/apelidos/${apelido.id}`)
      .expect(204);
    expect((await buscar(comoGerente, { busca: '13pm' })).body.total).toBe(0);
  });

  it('não remove apelido do catálogo padrão', async () => {
    const [s24u] = (await buscar(comoGerente, { busca: 's24u' })).body.itens;
    const padrao = s24u.apelidos.find((a: { padrao: boolean }) => a.padrao);
    const r = await comoGerente.delete(`${API}/aparelhos/modelos/${s24u.id}/apelidos/${padrao.id}`);
    expect(r.body.erro.codigo).toBe('CATALOGO_PADRAO');
  });
});

describe('normalização de texto', () => {
  it('a função do banco e a do código dão o mesmo resultado', async () => {
    const { normalizarChave } = await import('@loja/shared');
    const { sql } = await import('drizzle-orm');
    const exemplos = [
      'iPhone SE (2ª geração)',
      '  Película   3D ',
      'AÇÃO Ñandú Über',
      'Lilás Pôr-do-Sol',
      'Nº 1 – Cabo 2m',
      'Æ Œ Ø Ł “Ultra” Straße ½ × 2…',
      'Tela 6,1² — linha',
    ];
    for (const texto of exemplos) {
      const r = await amb.banco.execute(sql`select normalizar_texto(${texto}) as v`);
      expect(normalizarChave(texto), texto).toBe((r.rows[0] as { v: string }).v);
    }
  });
});
