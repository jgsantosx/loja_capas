import { codigoInterno, MODELOS_PRONTOS } from '@loja/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
/** Gerente das duas lojas, operando na L01. */
let comoGerente: Agente;
/** O mesmo gerente na L02 (loja só do teste de pendentes: as contagens são exatas). */
let comoGerenteL02: Agente;
let comoVendedor: Agente;
let comoOutraEmpresa: Agente;

const id = { capinhas: '', peliculas: '', preto: '', azul: '', iphone13: '' };
let contador = 0;

const ROLO_40 = MODELOS_PRONTOS.find((m) => m.nome === 'Rolo 40 × 25 mm')!;
const FOLHA_65 = MODELOS_PRONTOS.find((m) => m.nome.startsWith('Folha A4, 65'))!;

interface Produto {
  id: string;
  variacoes: { id: string; sku: string }[];
}

/** Produto com as variações pedidas (cada uma com cor e iPhone 13). */
async function novoProduto(
  variacoes: Record<string, unknown>[] = [{}],
  extra: Record<string, unknown> = {},
): Promise<Produto> {
  const r = await comoGerente.post(`${API}/produtos`).send({
    nome: `Capinha Etiqueta ${++contador}`,
    categoriaId: id.capinhas,
    precoVenda: 4990,
    variacoes: variacoes.map((v) => ({
      corId: id.preto,
      compatibilidades: [{ modeloAparelhoId: id.iphone13 }],
      ...v,
    })),
    ...extra,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as Produto;
}

/** Variações por cor: a API lista pela ordem do SKU, não da criação. */
function porCor(p: Produto): { preta: string; azul: string } {
  const de = (sufixo: string) => p.variacoes.find((v) => v.sku.includes(sufixo))?.id ?? '';
  return { preta: de('-PRT'), azul: de('-AZL') };
}

async function entrada(agente: Agente, variacaoId: string, quantidade: number) {
  const r = await agente
    .post(`${API}/entradas`)
    .send({ itens: [{ variacaoId, quantidade, custoUnitario: 1500 }] });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
}

async function criarModelo(dados: Record<string, unknown>) {
  const r = await comoGerente.post(`${API}/etiquetas/modelos`).send(dados);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string; padrao: boolean } & Record<string, unknown>;
}

let modeloRolo = '';

async function imprimir(agente: Agente, itens: { variacaoId: string; quantidade: number }[]) {
  return agente.post(`${API}/etiquetas/impressoes`).send({ modeloId: modeloRolo, itens });
}

async function dados(variacaoIds: string[]) {
  const r = await comoGerente.post(`${API}/etiquetas/dados`).send({ variacaoIds });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body as { variacaoId: string; codigoBarras: string | null; preco: number }[];
}

beforeAll(async () => {
  amb = await criarAmbiente();
  empresa = await criarEmpresa(amb.banco, { lojas: ['L01', 'L02'] });
  const gerente = await criarUsuario(amb.banco, {
    empresaId: empresa.empresaId,
    papel: 'GERENTE',
    lojaIds: empresa.lojaIds,
  });
  const vendedor = await criarUsuario(amb.banco, {
    empresaId: empresa.empresaId,
    papel: 'VENDEDOR',
    lojaIds: [empresa.lojaIds[0]!],
  });
  const outra = await criarEmpresa(amb.banco, { nome: 'Outra' });
  const admOutra = await criarUsuario(amb.banco, { empresaId: outra.empresaId, papel: 'ADMIN' });

  comoGerente = await amb.logar(gerente.email);
  await comoGerente.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[0] });
  comoGerenteL02 = await amb.logar(gerente.email);
  await comoGerenteL02.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[1] });
  comoVendedor = await amb.logar(vendedor.email);
  comoOutraEmpresa = await amb.logar(admOutra.email);

  for (const c of (await comoGerente.get(`${API}/categorias`)).body) {
    if (c.nome === 'Capinhas') id.capinhas = c.id;
    if (c.nome === 'Películas') id.peliculas = c.id;
  }
  for (const c of (await comoGerente.get(`${API}/cores`)).body) {
    if (c.nome === 'Preto') id.preto = c.id;
    if (c.nome === 'Azul') id.azul = c.id;
  }
  const m = await comoGerente.get(`${API}/aparelhos/modelos`).query({ busca: 'iPhone 13' });
  id.iphone13 = m.body.itens.find((x: { nome: string }) => x.nome === 'iPhone 13').id;
  modeloRolo = (await criarModelo(ROLO_40)).id;
});
afterAll(() => amb.fechar());

describe('modelos de etiqueta', () => {
  it('o primeiro é o padrão; marcar outro como padrão tira do anterior', async () => {
    const lista = await comoGerente.get(`${API}/etiquetas/modelos`);
    expect(lista.body).toHaveLength(1);
    expect(lista.body[0]).toMatchObject({ id: modeloRolo, padrao: true, larguraMm: 40 });

    const folha = await criarModelo({ ...FOLHA_65, padrao: true });
    expect(folha).toMatchObject({
      padrao: true,
      formato: 'FOLHA',
      linhas: 13,
      margemSuperiorMm: 10.7,
    });
    const depois = await comoGerente.get(`${API}/etiquetas/modelos`);
    expect(depois.body.map((m: { id: string; padrao: boolean }) => [m.id, m.padrao])).toEqual([
      [folha.id, true],
      [modeloRolo, false],
    ]);

    // Volta o rolo como padrão (os outros testes usam o rolo).
    const r = await comoGerente
      .patch(`${API}/etiquetas/modelos/${modeloRolo}`)
      .send({ ...ROLO_40, padrao: true, ativo: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    // O padrão não pode ser desativado.
    const inativo = await comoGerente
      .patch(`${API}/etiquetas/modelos/${modeloRolo}`)
      .send({ ...ROLO_40, padrao: true, ativo: false });
    expect(inativo.status).toBe(422);
    expect(inativo.body.erro.codigo).toBe('MODELO_PADRAO_INATIVO');
  });

  it('recusa medidas que não cabem, nome repetido e quem não pode', async () => {
    const grande = await comoGerente
      .post(`${API}/etiquetas/modelos`)
      .send({ ...FOLHA_65, nome: 'Grande', colunas: 6 });
    expect(grande.status).toBe(400);
    const repetido = await comoGerente
      .post(`${API}/etiquetas/modelos`)
      .send({ ...ROLO_40, nome: 'ROLO 40 × 25 MM' });
    expect(repetido.status).toBe(409);
    expect(repetido.body.erro.mensagem).toMatch(/modelo de etiqueta com este nome/);

    // Vendedor vê os modelos, mas não cria.
    expect((await comoVendedor.get(`${API}/etiquetas/modelos`)).status).toBe(200);
    const vendedor = await comoVendedor
      .post(`${API}/etiquetas/modelos`)
      .send({ ...ROLO_40, nome: 'Do vendedor' });
    expect(vendedor.status).toBe(403);

    // Outra empresa não vê nem altera.
    expect((await comoOutraEmpresa.get(`${API}/etiquetas/modelos`)).body).toEqual([]);
    const alheio = await comoOutraEmpresa
      .patch(`${API}/etiquetas/modelos/${modeloRolo}`)
      .send({ ...ROLO_40, padrao: false, ativo: true });
    expect(alheio.status).toBe(404);
  });
});

describe('código de barras da etiqueta (regra ET1)', () => {
  it('interno; senão EAN-13 de fabricante só do item; senão nenhum, até gerar', async () => {
    const comInterno = await novoProduto([{ gerarCodigoInterno: true }]);
    const exclusivo = await novoProduto([{ codigosBarras: ['7891234567895'] }]);
    // O fabricante usa o mesmo código nas duas cores: o leitor não saberia qual é.
    const repetido = await novoProduto([
      { codigosBarras: ['7890000000017'] },
      { corId: id.azul, codigosBarras: ['7890000000017'] },
    ]);
    const naoEan = await novoProduto([{ codigosBarras: ['ABC-1234'] }]);
    const digitoErrado = await novoProduto([{ codigosBarras: ['7891234567894'] }]);

    const ids = [
      comInterno.variacoes[0]!.id,
      exclusivo.variacoes[0]!.id,
      repetido.variacoes[0]!.id,
      naoEan.variacoes[0]!.id,
      digitoErrado.variacoes[0]!.id,
    ];
    const antes = await dados(ids);
    expect(antes[0]!.codigoBarras).toMatch(/^20\d{11}$/);
    expect(antes.slice(1).map((d) => d.codigoBarras)).toEqual(['7891234567895', null, null, null]);

    // Vendedor não gera código; o gerente gera só para quem não tem.
    const negado = await comoVendedor
      .post(`${API}/etiquetas/codigos-internos`)
      .send({ variacaoIds: ids });
    expect(negado.status).toBe(403);
    const gerados = await comoGerente
      .post(`${API}/etiquetas/codigos-internos`)
      .send({ variacaoIds: ids });
    expect(gerados.status, JSON.stringify(gerados.body)).toBe(200);
    expect(gerados.body.gerados).toBe(3);
    const codigos = gerados.body.itens.map((d: { codigoBarras: string }) => d.codigoBarras);
    expect(codigos[0]).toBe(antes[0]!.codigoBarras);
    expect(codigos[1]).toBe('7891234567895');
    for (const c of codigos.slice(2)) expect(c).toMatch(/^20\d{11}$/);
    expect(new Set(codigos).size).toBe(5);

    // De novo: nada a gerar. O código interno aparece no cadastro do item.
    const deNovo = await comoGerente
      .post(`${API}/etiquetas/codigos-internos`)
      .send({ variacaoIds: ids });
    expect(deNovo.body.gerados).toBe(0);
    const item = await comoGerente.get(`${API}/variacoes/${ids[2]}`);
    expect(item.body.codigosBarras).toContainEqual(
      expect.objectContaining({ codigo: codigos[2], tipo: 'INTERNO' }),
    );
    // A outra cor do produto continua sem código próprio.
    expect((await dados([repetido.variacoes[1]!.id]))[0]!.codigoBarras).toBeNull();
    expect(codigoInterno(1)).toMatch(/^20/);
  });

  it('item de outra empresa não existe', async () => {
    const p = await novoProduto();
    const r = await comoOutraEmpresa
      .post(`${API}/etiquetas/dados`)
      .send({ variacaoIds: [p.variacoes[0]!.id] });
    expect(r.status).toBe(404);
  });
});

describe('impressão', () => {
  it('registra com o preço e o código de agora e devolve o que imprimir', async () => {
    const p = await novoProduto([
      { gerarCodigoInterno: true },
      { corId: id.azul, precoVenda: 5990 },
    ]);
    const { preta, azul } = porCor(p);
    const r = await imprimir(comoVendedor, [
      { variacaoId: preta, quantidade: 3 },
      { variacaoId: azul, quantidade: 1 },
    ]);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.totalEtiquetas).toBe(4);
    expect(r.body.itens).toEqual([
      expect.objectContaining({
        variacaoId: preta,
        quantidade: 3,
        preco: 4990,
        nome: expect.stringMatching(/^Capinha Etiqueta/),
        detalhe: 'Preto · iPhone 13',
        codigoBarras: expect.stringMatching(/^20/),
      }),
      expect.objectContaining({
        variacaoId: azul,
        quantidade: 1,
        preco: 5990,
        detalhe: 'Azul · iPhone 13',
        codigoBarras: null,
      }),
    ]);

    // Histórico: gravado uma vez, nunca alterado.
    const linhas = await amb.banco.execute<{ preco: number; quantidade: number }>(
      sql`select preco, quantidade from impressoes_etiquetas_itens
          where impressao_id = ${r.body.id} order by quantidade desc`,
    );
    expect(linhas.rows).toEqual([
      { preco: 4990, quantidade: 3 },
      { preco: 5990, quantidade: 1 },
    ]);
    await expect(
      amb.banco.execute(
        sql`update impressoes_etiquetas_itens set preco = 1 where impressao_id = ${r.body.id}`,
      ),
    ).rejects.toThrow();
    await expect(
      amb.banco.execute(sql`delete from impressoes_etiquetas where id = ${r.body.id}`),
    ).rejects.toThrow();
  });

  it('recusa item desativado, modelo desativado, item repetido e excesso', async () => {
    const p = await novoProduto();
    const v = p.variacoes[0]!.id;
    const desativar = await comoGerente.patch(`${API}/variacoes/${v}`).send({ ativo: false });
    expect(desativar.status, JSON.stringify(desativar.body)).toBe(200);
    const inativo = await imprimir(comoGerente, [{ variacaoId: v, quantidade: 1 }]);
    expect(inativo.status).toBe(422);
    expect(inativo.body.erro.codigo).toBe('ITEM_INATIVO');

    const ativo = (await novoProduto()).variacoes[0]!.id;
    const outro = await criarModelo({ ...ROLO_40, nome: 'Rolo velho' });
    await comoGerente
      .patch(`${API}/etiquetas/modelos/${outro.id}`)
      .send({ ...ROLO_40, nome: 'Rolo velho', padrao: false, ativo: false });
    const modeloInativo = await comoGerente
      .post(`${API}/etiquetas/impressoes`)
      .send({ modeloId: outro.id, itens: [{ variacaoId: ativo, quantidade: 1 }] });
    expect(modeloInativo.status).toBe(422);
    expect(modeloInativo.body.erro.codigo).toBe('MODELO_INATIVO');

    const repetido = await imprimir(comoGerente, [
      { variacaoId: ativo, quantidade: 1 },
      { variacaoId: ativo, quantidade: 2 },
    ]);
    expect(repetido.status).toBe(400);
    const demais = await imprimir(comoGerente, [{ variacaoId: ativo, quantidade: 1000 }]);
    expect(demais.status).toBe(400);
  });
});

describe('pendentes (regra ET3)', () => {
  it('sem etiqueta, preço alterado e de volta ao normal, por loja', async () => {
    const lista = async (situacao: string, extra: Record<string, string> = {}) => {
      const r = await comoGerenteL02
        .get(`${API}/etiquetas/pendentes`)
        .query({ situacao, ...extra });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body as {
        itens: {
          variacaoId: string;
          saldo: number;
          preco: number;
          ultimaImpressao: { preco: number } | null;
        }[];
        total: number;
        resumo: { PRECO_ALTERADO: number; SEM_ETIQUETA: number };
      };
    };
    const imprimirL02 = async (variacaoId: string, quantidade: number) => {
      const r = await comoGerenteL02
        .post(`${API}/etiquetas/impressoes`)
        .send({ modeloId: modeloRolo, itens: [{ variacaoId, quantidade }] });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
    };

    const p = await novoProduto([{}, { corId: id.azul }]);
    const { preta, azul } = porCor(p);
    const semSaldo = (await novoProduto()).variacoes[0]!.id;
    expect((await lista('SEM_ETIQUETA')).resumo).toEqual({ PRECO_ALTERADO: 0, SEM_ETIQUETA: 0 });

    // Entrou na L02: as duas cores pedem etiqueta; o item sem saldo, não.
    await entrada(comoGerenteL02, preta, 4);
    await entrada(comoGerenteL02, azul, 2);
    const sem = await lista('SEM_ETIQUETA');
    expect(sem.resumo).toEqual({ PRECO_ALTERADO: 0, SEM_ETIQUETA: 2 });
    // Ordem: nome do produto, depois SKU (AZL antes de PRT).
    expect(sem.itens.map((i) => [i.variacaoId, i.saldo])).toEqual([
      [azul, 2],
      [preta, 4],
    ]);
    expect(sem.itens.some((i) => i.variacaoId === semSaldo)).toBe(false);

    // Imprimiu as etiquetas da preta na L02 (a impressão na L01 não conta para a L02).
    await imprimir(comoGerente, [{ variacaoId: azul, quantidade: 2 }]);
    await imprimirL02(preta, 4);
    expect((await lista('SEM_ETIQUETA')).itens.map((i) => i.variacaoId)).toEqual([azul]);

    // O preço do produto subiu: a preta pede etiqueta nova; a azul continua sem etiqueta.
    const preco = await comoGerente.patch(`${API}/produtos/${p.id}`).send({ precoVenda: 5490 });
    expect(preco.status, JSON.stringify(preco.body)).toBe(200);
    const alterado = await lista('PRECO_ALTERADO');
    expect(alterado.resumo).toEqual({ PRECO_ALTERADO: 1, SEM_ETIQUETA: 1 });
    expect(alterado.itens).toEqual([
      expect.objectContaining({
        variacaoId: preta,
        preco: 5490,
        saldo: 4,
        ultimaImpressao: expect.objectContaining({ preco: 4990 }),
      }),
    ]);

    // Filtro de categoria.
    expect((await lista('PRECO_ALTERADO', { categoriaId: id.peliculas })).total).toBe(0);
    expect((await lista('PRECO_ALTERADO', { categoriaId: id.capinhas })).total).toBe(1);

    // Voltou ao preço da etiqueta: não está mais pendente. Nova etiqueta com o preço novo, idem.
    await comoGerente.patch(`${API}/produtos/${p.id}`).send({ precoVenda: 4990 });
    expect((await lista('PRECO_ALTERADO')).total).toBe(0);
    await comoGerente.patch(`${API}/variacoes/${preta}`).send({ precoVenda: 3990 });
    expect((await lista('PRECO_ALTERADO')).total).toBe(1);
    await imprimirL02(preta, 4);
    await imprimirL02(azul, 2);
    expect((await lista('SEM_ETIQUETA')).resumo).toEqual({ PRECO_ALTERADO: 0, SEM_ETIQUETA: 0 });
  });
});
