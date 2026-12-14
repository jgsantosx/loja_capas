import { randomUUID } from 'node:crypto';
import { type SQL, sql } from 'drizzle-orm';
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
/** L01: o histórico do critério da fase (nada mais acontece nesta loja). */
let comoGerente: Agente;
/** L02: estoque parado. */
let comoGerenteL02: Agente;
let comoVendedor: Agente;
let comoOutraEmpresa: Agente;

const id = {
  capinhas: '',
  peliculas: '',
  cabos: '',
  fones: '',
  preto: '',
  azul: '',
  branco: '',
  apple: '',
  samsung: '',
  iphone13: '',
  iphone14: '',
  s24u: '',
  usbc: '',
  pix: '',
  fornecedorA: '',
  fornecedorB: '',
};

const FUSO = 'America/Sao_Paulo';

/** Data em São Paulo `n` dias atrás ("2026-11-24"). */
const dia = (n: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(
    new Date(Date.now() - n * 86_400_000),
  );

/** Um horário de São Paulo ("2026-11-24 23:30"). */
const local = (quando: string) => sql`(${quando}::timestamp at time zone ${FUSO})`;
/** `n` dias antes de agora. */
const atras = (n: number) => sql`(now() - make_interval(days => ${n}::int))`;

/* ── Apoio ─────────────────────────────────────────────────────────────── */

async function ok<T = Record<string, unknown>>(
  r: Promise<{ status: number; body: unknown }>,
  status = 200,
): Promise<T> {
  const resposta = await r;
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(status);
  return resposta.body as T;
}

interface VariacaoCriada {
  id: string;
  sku: string;
  cor: { id: string } | null;
}

/** Produto com variações; devolve id e SKU de cada variação, na ordem enviada (pela cor). */
async function criar(corpo: {
  variacoes: ({ corId?: string } & Record<string, unknown>)[];
  [campo: string]: unknown;
}): Promise<VariacaoCriada[]> {
  const p = await ok<{ variacoes: VariacaoCriada[] }>(
    comoGerente.post(`${API}/produtos`).send(corpo),
    201,
  );
  return corpo.variacoes.map((v) => p.variacoes.find((c) => (c.cor?.id ?? undefined) === v.corId)!);
}

async function entrada(
  agente: Agente,
  itens: [string, number, number][],
  extra: Record<string, unknown> = {},
) {
  const r = await ok<{ id: string }>(
    agente.post(`${API}/entradas`).send({
      itens: itens.map(([variacaoId, quantidade, custoUnitario]) => ({
        variacaoId,
        quantidade,
        custoUnitario,
      })),
      ...extra,
    }),
    201,
  );
  return r.id;
}

async function vender(
  agente: Agente,
  itens: [string, number, number][],
  descontoGeral = 0,
  autorizarNegativo = false,
) {
  const subtotal = itens.reduce((s, [, q, p]) => s + q * p, 0);
  const r = await ok<{ id: string }>(
    agente.post(`${API}/vendas`).send({
      chaveIdempotencia: randomUUID(),
      itens: itens.map(([variacaoId, quantidade, precoUnitario]) => ({
        variacaoId,
        quantidade,
        precoUnitario,
      })),
      descontoGeral,
      autorizarNegativo,
      pagamentos: [{ formaPagamentoId: id.pix, valor: subtotal - descontoGeral }],
    }),
    201,
  );
  return r.id;
}

async function saida(agente: Agente, motivo: string, variacaoId: string, quantidade: number) {
  const r = await ok<{ id: string }>(
    agente.post(`${API}/saidas`).send({ motivo, itens: [{ variacaoId, quantidade }] }),
    201,
  );
  return r.id;
}

async function cancelar(agente: Agente, rota: 'vendas' | 'saidas' | 'entradas', docId: string) {
  await ok(agente.post(`${API}/${rota}/${docId}/cancelar`).send({ motivo: 'Teste do relatório' }));
}

async function inventariar(agente: Agente, itens: { variacaoId: string; quantidade: number }[]) {
  const inv = await ok<{ id: string }>(agente.post(`${API}/inventarios`).send({}), 201);
  await ok(agente.put(`${API}/inventarios/${inv.id}/itens`).send({ itens }));
  await ok(agente.post(`${API}/inventarios/${inv.id}/finalizar`));
  return inv.id;
}

/**
 * Leva um documento e as movimentações dele para outra data (e o cancelamento, se houver).
 * Só no banco de teste: desliga os gatilhos que protegem o histórico.
 */
async function naData(
  tabela: 'vendas' | 'entradas' | 'saidas' | 'inventarios',
  docId: string,
  quando: SQL,
  cancelamento?: SQL,
) {
  await amb.banco.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(
      tabela === 'inventarios'
        ? sql`update inventarios set criado_em = ${quando}, finalizado_em = ${quando} where id = ${docId}`
        : sql`update ${sql.identifier(tabela)} set criado_em = ${quando} where id = ${docId}`,
    );
    await tx.execute(sql`update movimentacoes set ocorrido_em = ${quando}
      where origem_id = ${docId} and tipo <> 'ESTORNO'`);
    if (cancelamento) {
      await tx.execute(
        sql`update ${sql.identifier(tabela)} set cancelado_em = ${cancelamento} where id = ${docId}`,
      );
      await tx.execute(sql`update movimentacoes set ocorrido_em = ${cancelamento}
        where origem_id = ${docId} and tipo = 'ESTORNO'`);
    }
  });
}

const relatorio = <T = Record<string, unknown>>(
  agente: Agente,
  rota: string,
  consulta: Record<string, unknown>,
) => ok<T>(agente.get(`${API}/relatorios/${rota}`).query(consulta));

/* ── Ambiente ──────────────────────────────────────────────────────────── */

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
  const admOutra = await criarUsuario(amb.banco, {
    empresaId: outra.empresaId,
    papel: 'ADMIN',
    lojaIds: outra.lojaIds,
  });

  comoGerente = await amb.logar(gerente.email);
  await comoGerente.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[0] });
  comoGerenteL02 = await amb.logar(gerente.email);
  await comoGerenteL02.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[1] });
  comoVendedor = await amb.logar(vendedor.email);
  await comoVendedor.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[0] });
  comoOutraEmpresa = await amb.logar(admOutra.email);
  await comoOutraEmpresa.put(`${API}/auth/sessao/loja`).send({ lojaId: outra.lojaIds[0] });

  const nomes = (lista: { id: string; nome: string }[]) =>
    new Map(lista.map((x) => [x.nome, x.id]));
  const categorias = nomes((await comoGerente.get(`${API}/categorias`)).body);
  id.capinhas = categorias.get('Capinhas')!;
  id.peliculas = categorias.get('Películas')!;
  id.cabos = categorias.get('Cabos')!;
  id.fones = categorias.get('Fones de Ouvido')!;
  const cores = nomes((await comoGerente.get(`${API}/cores`)).body);
  id.preto = cores.get('Preto')!;
  id.azul = cores.get('Azul')!;
  id.branco = cores.get('Branco')!;
  const marcas = nomes((await comoGerente.get(`${API}/aparelhos/marcas`)).body);
  id.apple = marcas.get('Apple')!;
  id.samsung = marcas.get('Samsung')!;
  const modelo = async (busca: string, nome: string) =>
    (await comoGerente.get(`${API}/aparelhos/modelos`).query({ busca })).body.itens.find(
      (m: { nome: string }) => m.nome === nome,
    ).id as string;
  id.iphone13 = await modelo('iPhone 13', 'iPhone 13');
  id.iphone14 = await modelo('iPhone 14', 'iPhone 14');
  id.s24u = await modelo('S24 Ultra', 'Galaxy S24 Ultra');
  id.usbc = nomes((await comoGerente.get(`${API}/aparelhos/conectores`)).body).get('USB-C')!;
  for (const f of (await comoGerente.get(`${API}/formas-pagamento`)).body) {
    if (f.tipo === 'PIX') id.pix = f.id;
  }
  const a = await ok<{ id: string }>(
    comoGerente
      .post(`${API}/fornecedores`)
      .send({ razaoSocial: 'Atacado de Capas Ltda', nomeFantasia: 'Atacado A' }),
    201,
  );
  id.fornecedorA = a.id;
  const b = await ok<{ id: string }>(
    comoGerente.post(`${API}/fornecedores`).send({ razaoSocial: 'Bazar B' }),
    201,
  );
  id.fornecedorB = b.id;
});
afterAll(() => amb.fechar());

/* ── Critério da fase ──────────────────────────────────────────────────── */

describe('critério da fase: os números batem com o histórico', () => {
  /** A e B: a mesma capinha (iPhone 13) em duas cores; C: película do Galaxy S24 Ultra. */
  const h = { A: '', B: '', C: '', v1: '', v2: '' };
  const periodo = () => ({ de: dia(30), ate: dia(0) });

  beforeAll(async () => {
    const capinha = await criar({
      nome: 'Capinha Relatório',
      categoriaId: id.capinhas,
      precoVenda: 4990,
      variacoes: [
        { corId: id.preto, compatibilidades: [{ modeloAparelhoId: id.iphone13 }] },
        {
          corId: id.azul,
          precoVenda: 8990,
          compatibilidades: [{ modeloAparelhoId: id.iphone13 }],
        },
      ],
    });
    h.A = capinha[0]!.id;
    h.B = capinha[1]!.id;
    const [pelicula] = await criar({
      nome: 'Película Relatório',
      categoriaId: id.peliculas,
      precoVenda: 2990,
      variacoes: [{ compatibilidades: [{ modeloAparelhoId: id.s24u }] }],
    });
    h.C = pelicula!.id;

    // Há 30 dias: compras (uma do Atacado A, outra sem fornecedor).
    const e1 = await entrada(
      comoGerente,
      [
        [h.A, 10, 1000],
        [h.B, 5, 2000],
      ],
      { fornecedorId: id.fornecedorA },
    );
    await naData('entradas', e1, local(`${dia(30)} 09:00`));
    const e2 = await entrada(comoGerente, [[h.C, 8, 500]]);
    await naData('entradas', e2, local(`${dia(30)} 09:30`));

    // Há 20 dias: duas vendas, uma às 23:30 (já é o dia seguinte em UTC).
    h.v1 = await vender(
      comoGerente,
      [
        [h.A, 2, 4990],
        [h.B, 1, 8990],
      ],
      990,
    );
    await naData('vendas', h.v1, local(`${dia(20)} 12:00`));
    h.v2 = await vender(comoGerente, [[h.C, 1, 2990]]);
    await naData('vendas', h.v2, local(`${dia(20)} 23:30`));

    // Venda há 15 dias, cancelada no dia seguinte: não conta como venda.
    const v3 = await vender(comoGerente, [[h.A, 1, 4990]]);
    await cancelar(comoGerente, 'vendas', v3);
    await naData('vendas', v3, local(`${dia(15)} 10:00`), local(`${dia(14)} 10:00`));

    // Há 12 dias: avaria e brinde; há 10, uma perda cancelada no dia seguinte.
    const s1 = await saida(comoGerente, 'AVARIA', h.B, 1);
    await naData('saidas', s1, local(`${dia(12)} 10:00`));
    const s2 = await saida(comoGerente, 'BRINDE', h.C, 1);
    await naData('saidas', s2, local(`${dia(12)} 11:00`));
    const s3 = await saida(comoGerente, 'PERDA', h.A, 1);
    await cancelar(comoGerente, 'saidas', s3);
    await naData('saidas', s3, local(`${dia(10)} 10:00`), local(`${dia(9)} 10:00`));

    // Há 8 dias: inventário (faltam 2 de A, sobra 1 de B).
    const inv = await inventariar(comoGerente, [
      { variacaoId: h.A, quantidade: 6 },
      { variacaoId: h.B, quantidade: 4 },
    ]);
    await naData('inventarios', inv, local(`${dia(8)} 18:00`));

    // Há 5 dias: planilha leva C de 6 para 10 (custo R$ 5,00).
    await ok(
      comoGerente.post(`${API}/importacoes`).send({
        arquivo: 'carga.xlsx',
        linhas: [{ linha: 2, sku: pelicula!.sku, quantidade: 10, custo: 5 }],
      }),
      201,
    );
    const [importacao] = (
      await amb.banco.execute(sql`select id from inventarios
        where loja_id = ${empresa.lojaIds[0]} and origem = 'IMPORTACAO'`)
    ).rows as { id: string }[];
    await naData('inventarios', importacao!.id, local(`${dia(5)} 08:00`));

    // Há 2 dias: compra do Bazar B, cancelada ontem.
    const e3 = await entrada(comoGerente, [[h.C, 4, 600]], { fornecedorId: id.fornecedorB });
    await cancelar(comoGerente, 'entradas', e3);
    await naData('entradas', e3, local(`${dia(2)} 10:00`), local(`${dia(1)} 10:00`));
  });

  it('resumo: vendas, lucro bruto, perdas e estoque', async () => {
    const r = await relatorio<{
      vendas: Record<string, number>;
      perdas: unknown;
      estoque: Record<string, number>;
    }>(comoGerente, 'resumo', periodo());
    // Vendas finalizadas: V1 (A×2 + B×1, desconto de 9,90) e V2 (C×1). V3 foi cancelada.
    expect(r.vendas).toEqual({
      vendas: 2,
      unidades: 4,
      bruto: 2 * 4990 + 8990 + 2990,
      descontos: 990,
      devolucoes: 0,
      unidadesDevolvidas: 0,
      faturamento: 2 * 4990 + 8990 - 990 + 2990,
      custo: 2 * 1000 + 2000 + 500,
      lucroBruto: 20970 - 4500,
      unidadesSemCusto: 0,
      canceladas: 1,
      valorCancelado: 4990,
    });
    // O mesmo que o fechamento do histórico de vendas (Fase 4) e os detalhes das vendas.
    const historico = await ok<{ resumo: Record<string, number> }>(
      comoGerente.get(`${API}/vendas`).query(periodo()),
    );
    expect(historico.resumo).toMatchObject({
      quantidade: r.vendas.vendas,
      total: r.vendas.faturamento,
      descontoTotal: r.vendas.descontos,
    });
    let custoDosDetalhes = 0;
    for (const venda of [h.v1, h.v2]) {
      const d = await ok<{ custoTotal: number }>(comoGerente.get(`${API}/vendas/${venda}`));
      custoDosDetalhes += d.custoTotal;
    }
    expect(custoDosDetalhes).toBe(r.vendas.custo);

    // Perdas: avaria de B e as 2 que faltaram de A. A perda cancelada não conta.
    expect(r.perdas).toEqual({
      avaria: { unidades: 1, custo: 2000 },
      perda: { unidades: 0, custo: 0 },
      devolucoesDefeito: { unidades: 0, custo: 0 },
      faltasInventario: { unidades: 2, custo: 2000 },
      total: { unidades: 3, custo: 4000 },
      sobrasInventario: { unidades: 1, custo: 2000 },
    });

    // Estoque agora = soma dos saldos da loja.
    const saldos = (
      await amb.banco.execute(sql`select quantidade, custo_medio from estoques
        where loja_id = ${empresa.lojaIds[0]}`)
    ).rows as { quantidade: number; custo_medio: string }[];
    expect(r.estoque).toMatchObject({
      skusComSaldo: 3,
      unidades: saldos.reduce((s, l) => s + l.quantidade, 0),
      valorCusto: saldos.reduce((s, l) => s + Math.round(l.quantidade * Number(l.custo_medio)), 0),
      valorVenda: 6 * 4990 + 4 * 8990 + 10 * 2990,
      skusSemCusto: 0,
      skusNegativos: 0,
      unidadesNegativas: 0,
      semEstoque: 0,
      baixo: 0,
    });
    expect(r.estoque.unidades).toBe(20);
    // Produtos e SKUs ativos: os mesmos números da consulta do catálogo.
    const catalogo = await ok<{ total: number }>(
      comoGerente.get(`${API}/variacoes`).query({ ativo: 'true', porPagina: 1 }),
    );
    expect(r.estoque.skus).toBe(catalogo.total);
  });

  it('vendas por dia, semana e mês somam o mesmo total, no dia do fuso da empresa', async () => {
    const resumo = await relatorio<{ vendas: Record<string, number> }>(
      comoGerente,
      'resumo',
      periodo(),
    );
    const { canceladas: _c, valorCancelado: _v, ...totais } = resumo.vendas;
    type Serie = {
      grupos: { inicio: string; fim: string; vendas: number; faturamento: number }[];
      total: Record<string, number>;
      porCategoria: { categoria: { nome: string }; faturamento: number; custo: number }[];
    };
    const porDia = await relatorio<Serie>(comoGerente, 'vendas', { ...periodo(), agrupar: 'DIA' });
    expect(porDia.grupos).toHaveLength(31);
    expect(porDia.total).toEqual(totais);
    expect(porDia.grupos.filter((g) => g.vendas > 0)).toEqual([
      expect.objectContaining({ inicio: dia(20), fim: dia(20), vendas: 2, faturamento: 20970 }),
    ]);
    expect(porDia.porCategoria.map((c) => [c.categoria.nome, c.faturamento, c.custo])).toEqual([
      ['Capinhas', 17980, 4000],
      ['Películas', 2990, 500],
    ]);
    for (const agrupar of ['SEMANA', 'MES']) {
      const serie = await relatorio<Serie>(comoGerente, 'vendas', { ...periodo(), agrupar });
      expect(serie.total).toEqual(totais);
      expect(serie.grupos[0]!.inicio).toBe(dia(30));
      expect(serie.grupos.at(-1)!.fim).toBe(dia(0));
    }
    // A venda das 23:30 conta no dia dela em São Paulo, não no dia seguinte (UTC).
    const noDia = await relatorio<{ vendas: { vendas: number } }>(comoGerente, 'resumo', {
      de: dia(20),
      ate: dia(20),
    });
    expect(noDia.vendas.vendas).toBe(2);
    const seguinte = await relatorio<{ vendas: { vendas: number } }>(comoGerente, 'resumo', {
      de: dia(19),
      ate: dia(19),
    });
    expect(seguinte.vendas.vendas).toBe(0);
  });

  it('produtos: mais vendidos, maior saída, perdas e por produto', async () => {
    type Ranking = {
      itens: {
        variacao: { id: string } | null;
        produto: { nome: string };
        skus: number;
        vendidos: number;
        faturamento: number;
        custo: number;
        saidasManuais: number;
        saidaTotal: number;
        perdas: number;
        saldo: number;
      }[];
      total: number;
    };
    const r = await relatorio<Ranking>(comoGerente, 'produtos', { ...periodo(), porPagina: 100 });
    expect(
      r.itens.map((l) => [l.variacao!.id, l.vendidos, l.saidasManuais, l.perdas, l.saldo]),
    ).toEqual([
      [h.A, 2, 0, 2, 6],
      [h.B, 1, 1, 1, 4],
      [h.C, 1, 1, 0, 10],
    ]);
    expect(r.itens.reduce((s, l) => s + l.faturamento, 0)).toBe(20970);
    expect(r.itens.reduce((s, l) => s + l.custo, 0)).toBe(4500);

    const perdas = await relatorio<Ranking>(comoGerente, 'produtos', {
      ...periodo(),
      ordem: 'PERDAS',
    });
    expect(perdas.itens.map((l) => [l.variacao!.id, l.perdas])).toEqual([
      [h.A, 2],
      [h.B, 1],
    ]);

    const saida = await relatorio<Ranking>(comoGerente, 'produtos', {
      ...periodo(),
      ordem: 'SAIDA_TOTAL',
    });
    expect(saida.itens.map((l) => [l.variacao!.id, l.saidaTotal])).toEqual([
      [h.A, 2],
      [h.B, 2],
      [h.C, 2],
    ]);

    const porProduto = await relatorio<Ranking>(comoGerente, 'produtos', {
      ...periodo(),
      agrupar: 'PRODUTO',
    });
    expect(
      porProduto.itens.map((l) => [
        l.produto.nome,
        l.variacao,
        l.skus,
        l.vendidos,
        l.perdas,
        l.saldo,
      ]),
    ).toEqual([
      ['Capinha Relatório', null, 2, 3, 3, 10],
      ['Película Relatório', null, 1, 1, 0, 10],
    ]);

    const pagina2 = await relatorio<Ranking>(comoGerente, 'produtos', {
      ...periodo(),
      porPagina: 2,
      pagina: 2,
    });
    expect(pagina2.itens.map((l) => l.variacao!.id)).toEqual([h.C]);
    expect(pagina2.total).toBe(3);
    const alem = await relatorio<Ranking>(comoGerente, 'produtos', { ...periodo(), pagina: 9 });
    expect(alem).toMatchObject({ itens: [], total: 3 });
  });

  it('movimento: saldo inicial + entradas e saídas = saldo final', async () => {
    type Movimento = {
      saldoInicial: number;
      saldoFinal: number;
      linhas: { tipo: string; motivo: string | null; unidades: number; custo: number }[];
      comprasPorFornecedor: unknown[];
    };
    const m = await relatorio<Movimento>(comoGerente, 'movimento', periodo());
    expect(m.saldoInicial).toBe(0);
    expect(m.linhas).toEqual([
      { tipo: 'ENTRADA', motivo: null, unidades: 27, custo: 26400 },
      { tipo: 'ENTRADA_CANCELADA', motivo: null, unidades: -4, custo: -2400 },
      { tipo: 'VENDA', motivo: null, unidades: -5, custo: -5500 },
      { tipo: 'VENDA_CANCELADA', motivo: null, unidades: 1, custo: 1000 },
      { tipo: 'SAIDA', motivo: 'AVARIA', unidades: -1, custo: -2000 },
      { tipo: 'SAIDA', motivo: 'PERDA', unidades: -1, custo: -1000 },
      { tipo: 'SAIDA', motivo: 'BRINDE', unidades: -1, custo: -500 },
      { tipo: 'SAIDA_CANCELADA', motivo: null, unidades: 1, custo: 1000 },
      { tipo: 'INVENTARIO_SOBRA', motivo: null, unidades: 1, custo: 2000 },
      { tipo: 'INVENTARIO_FALTA', motivo: null, unidades: -2, custo: -2000 },
      { tipo: 'IMPORTACAO', motivo: null, unidades: 4, custo: 2000 },
    ]);
    expect(m.saldoFinal).toBe(m.saldoInicial + m.linhas.reduce((s, l) => s + l.unidades, 0));
    expect(m.saldoFinal).toBe(20);
    // Compras que continuam valendo (a do Bazar B foi cancelada); sem fornecedor por último.
    expect(m.comprasPorFornecedor).toEqual([
      {
        fornecedor: { id: id.fornecedorA, nome: 'Atacado A' },
        entradas: 1,
        unidades: 15,
        valor: 20000,
      },
      { fornecedor: null, entradas: 1, unidades: 8, valor: 4000 },
    ]);

    // Um pedaço do período começa com o saldo acumulado até ali.
    const meio = await relatorio<Movimento>(comoGerente, 'movimento', { de: dia(12), ate: dia(8) });
    expect(meio.saldoInicial).toBe(19);
    expect(meio.saldoFinal).toBe(16);
    expect(meio.linhas.map((l) => [l.motivo ?? l.tipo, l.unidades])).toEqual([
      ['AVARIA', -1],
      ['PERDA', -1],
      ['BRINDE', -1],
      ['SAIDA_CANCELADA', 1],
      ['INVENTARIO_SOBRA', 1],
      ['INVENTARIO_FALTA', -2],
    ]);
  });

  it('filtros por categoria, marca e modelo do aparelho', async () => {
    type Resumo = {
      vendas: Record<string, number>;
      perdas: { total: { unidades: number } };
      estoque: Record<string, number>;
    };
    const peliculas = await relatorio<Resumo>(comoGerente, 'resumo', {
      ...periodo(),
      categoriaId: id.peliculas,
    });
    expect(peliculas.vendas).toMatchObject({
      vendas: 1,
      unidades: 1,
      faturamento: 2990,
      custo: 500,
    });
    expect(peliculas.perdas.total.unidades).toBe(0);
    expect(peliculas.estoque).toMatchObject({ skusComSaldo: 1, unidades: 10 });

    const samsung = await relatorio<Resumo>(comoGerente, 'resumo', {
      ...periodo(),
      marcaAparelhoId: id.samsung,
    });
    expect(samsung.vendas).toEqual(peliculas.vendas);

    const iphone = await relatorio<Resumo>(comoGerente, 'resumo', {
      ...periodo(),
      modeloAparelhoId: id.iphone13,
    });
    expect(iphone.vendas).toMatchObject({
      vendas: 1,
      unidades: 3,
      faturamento: 17980,
      canceladas: 1,
      valorCancelado: 4990,
    });
    expect(iphone.perdas.total.unidades).toBe(3);
    expect(iphone.estoque).toMatchObject({ skusComSaldo: 2, unidades: 10 });

    const movimento = await relatorio<{ saldoInicial: number; saldoFinal: number }>(
      comoGerente,
      'movimento',
      { ...periodo(), categoriaId: id.peliculas },
    );
    expect(movimento).toMatchObject({ saldoInicial: 0, saldoFinal: 10 });
  });
});

/* ── Estoque parado ────────────────────────────────────────────────────── */

describe('estoque parado por modelo', () => {
  const s = { X: '', Y: '', Z: '', W: '', Q: '', R: '', produtoQ: '' };

  beforeAll(async () => {
    // X: capinha do iPhone 13 e do 14, nunca vendida.
    const [x] = await criar({
      nome: 'Capinha Parada',
      categoriaId: id.capinhas,
      precoVenda: 4990,
      variacoes: [
        {
          corId: id.preto,
          compatibilidades: [{ modeloAparelhoId: id.iphone13 }, { modeloAparelhoId: id.iphone14 }],
        },
      ],
    });
    s.X = x!.id;
    // Y: cabo USB-C, vendido há 70 dias.
    const [y] = await criar({
      nome: 'Cabo Parado',
      categoriaId: id.cabos,
      precoVenda: 1990,
      variacoes: [{ corId: id.branco, compatibilidades: [{ conectorId: id.usbc }] }],
    });
    s.Y = y!.id;
    // Z: vendida há 10 dias; W: chegou há 5 dias.
    const zw = await criar({
      nome: 'Capinha Girando',
      categoriaId: id.capinhas,
      precoVenda: 3990,
      variacoes: [
        { corId: id.preto, compatibilidades: [{ modeloAparelhoId: id.iphone13 }] },
        { corId: id.azul, compatibilidades: [{ modeloAparelhoId: id.iphone13 }] },
      ],
    });
    s.Z = zw[0]!.id;
    s.W = zw[1]!.id;
    // Q: fone sem aparelho, venda cancelada; R: vendeu tudo.
    const fone = await criar({
      nome: 'Fone Parado',
      categoriaId: id.fones,
      precoVenda: 9990,
      variacoes: [{ corId: id.preto }, { corId: id.branco }],
    });
    s.Q = fone[0]!.id;
    s.R = fone[1]!.id;
    const [linhaQ] = (
      await amb.banco.execute(sql`select produto_id from variacoes where id = ${s.Q}`)
    ).rows as { produto_id: string }[];
    s.produtoQ = linhaQ!.produto_id;

    const antiga = await entrada(comoGerenteL02, [
      [s.X, 3, 1000],
      [s.Y, 5, 800],
      [s.Z, 3, 1500],
      [s.Q, 2, 3000],
      [s.R, 1, 3000],
    ]);
    await naData('entradas', antiga, atras(100));
    const nova = await entrada(comoGerenteL02, [[s.W, 4, 1500]]);
    await naData('entradas', nova, atras(5));

    const vr = await vender(comoGerenteL02, [[s.R, 1, 9990]]);
    await naData('vendas', vr, atras(80));
    const vy = await vender(comoGerenteL02, [[s.Y, 1, 1990]]);
    await naData('vendas', vy, atras(70));
    const vq = await vender(comoGerenteL02, [[s.Q, 1, 9990]]);
    await cancelar(comoGerenteL02, 'vendas', vq);
    await naData('vendas', vq, atras(30), atras(29));
    const vz = await vender(comoGerenteL02, [[s.Z, 1, 3990]]);
    await naData('vendas', vz, atras(10));

    // Produto inativo com saldo continua aparecendo (é dinheiro parado).
    await ok(comoGerente.patch(`${API}/produtos/${s.produtoQ}`).send({ ativo: false }));
  });

  type Parado = {
    dias: number;
    totais: Record<string, number>;
    grupos: { aparelho: { chave: string; nome: string; marca: string | null }; skus: number }[];
    itens: {
      variacao: { id: string };
      ativo: boolean;
      saldo: number;
      valorCusto: number;
      ultimaVenda: string | null;
      diasParado: number;
    }[];
    total: number;
  };

  it('itens com saldo e sem venda há N dias, agrupados por aparelho', async () => {
    const r = await relatorio<Parado>(comoGerenteL02, 'estoque-parado', { dias: 60 });
    // X (nunca vendeu, 100 dias), Y (70 dias) e Q (a venda foi cancelada: 100 dias).
    // Z vendeu há 10 dias, W chegou há 5 e R não tem saldo.
    expect(
      r.itens.map((i) => [i.variacao.id, i.saldo, i.valorCusto, i.diasParado, i.ativo]),
    ).toEqual([
      [s.Q, 2, 6000, 100, false],
      [s.Y, 4, 3200, 70, true],
      [s.X, 3, 3000, 100, true],
    ]);
    expect(r.itens.find((i) => i.variacao.id === s.Q)!.ultimaVenda).toBeNull();
    expect(r.itens.find((i) => i.variacao.id === s.Y)!.ultimaVenda).not.toBeNull();
    // X serve em dois modelos: aparece nos dois grupos, mas conta uma vez no total.
    expect(r.totais).toEqual({
      skus: 3,
      unidades: 9,
      valorCusto: 12200,
      valorVenda: 2 * 9990 + 4 * 1990 + 3 * 4990,
    });
    expect(r.grupos.map((g) => [g.aparelho.nome, g.aparelho.marca, g.skus])).toEqual([
      ['Sem aparelho (universal)', null, 1],
      ['USB-C (conector)', null, 1],
      ['iPhone 13', 'Apple', 1],
      ['iPhone 14', 'Apple', 1],
    ]);

    // Os itens de um grupo (os grupos continuam todos).
    const iphone14 = r.grupos.find((g) => g.aparelho.nome === 'iPhone 14')!.aparelho.chave;
    const doGrupo = await relatorio<Parado>(comoGerenteL02, 'estoque-parado', {
      dias: 60,
      aparelho: iphone14,
    });
    expect(doGrupo.itens.map((i) => i.variacao.id)).toEqual([s.X]);
    expect(doGrupo.total).toBe(1);
    expect(doGrupo.grupos).toHaveLength(4);
    const universal = await relatorio<Parado>(comoGerenteL02, 'estoque-parado', {
      dias: 60,
      aparelho: 'NENHUM',
    });
    expect(universal.itens.map((i) => i.variacao.id)).toEqual([s.Q]);

    // Prazo maior: Y (70 dias) sai da lista.
    const oitenta = await relatorio<Parado>(comoGerenteL02, 'estoque-parado', { dias: 80 });
    expect(oitenta.itens.map((i) => i.variacao.id)).toEqual([s.Q, s.X]);

    // Filtros do catálogo: o modelo; a marca inclui o cabo USB-C (serve no iPhone 15).
    const iphone14Filtro = await relatorio<Parado>(comoGerenteL02, 'estoque-parado', {
      dias: 60,
      modeloAparelhoId: id.iphone14,
    });
    expect(iphone14Filtro.itens.map((i) => i.variacao.id)).toEqual([s.X]);
    expect(iphone14Filtro.totais.skus).toBe(1);
    const apple = await relatorio<Parado>(comoGerenteL02, 'estoque-parado', {
      dias: 60,
      marcaAparelhoId: id.apple,
    });
    expect(apple.itens.map((i) => i.variacao.id)).toEqual([s.Y, s.X]);
  });

  it('saldo negativo fica fora dos valores, e o movimento soma todos os saldos', async () => {
    // W tem 4; vende 5 com autorização: saldo −1.
    await vender(comoGerenteL02, [[s.W, 5, 3990]], 0, true);
    const r = await relatorio<{ estoque: Record<string, number> }>(comoGerenteL02, 'resumo', {
      de: dia(0),
      ate: dia(0),
    });
    expect(r.estoque).toMatchObject({ skusNegativos: 1, unidadesNegativas: -1 });
    const m = await relatorio<{ saldoFinal: number }>(comoGerenteL02, 'movimento', {
      de: dia(200),
      ate: dia(0),
    });
    expect(m.saldoFinal).toBe(r.estoque.unidades! + r.estoque.unidadesNegativas!);
    // Saldo negativo não é estoque parado.
    const parado = await relatorio<Parado>(comoGerenteL02, 'estoque-parado', { dias: 7 });
    expect(parado.itens.map((i) => i.variacao.id)).not.toContain(s.W);
  });
});

/* ── Acesso e validação ────────────────────────────────────────────────── */

describe('acesso e validação', () => {
  const periodo = { de: dia(30), ate: dia(0) };
  const rotas = ['resumo', 'vendas', 'produtos', 'estoque-parado', 'movimento'];

  it('só gerente e administrador veem relatórios', async () => {
    for (const rota of rotas) {
      const r = await comoVendedor.get(`${API}/relatorios/${rota}`).query(periodo);
      expect(r.status, rota).toBe(403);
    }
  });

  it('outra empresa não vê nada desta, nem filtrando pelos ids dela', async () => {
    const r = await relatorio<{ vendas: { vendas: number }; estoque: Record<string, number> }>(
      comoOutraEmpresa,
      'resumo',
      { ...periodo, categoriaId: id.capinhas },
    );
    expect(r.vendas.vendas).toBe(0);
    expect(r.estoque).toMatchObject({ produtos: 0, skus: 0, unidades: 0 });
    const parado = await relatorio<{ total: number }>(comoOutraEmpresa, 'estoque-parado', {
      dias: 7,
    });
    expect(parado.total).toBe(0);
  });

  it('recusa período invertido ou longo demais', async () => {
    const invertido = await comoGerente
      .get(`${API}/relatorios/resumo`)
      .query({ de: dia(0), ate: dia(5) });
    expect(invertido.status).toBe(400);
    const porDia = await comoGerente
      .get(`${API}/relatorios/vendas`)
      .query({ de: dia(400), ate: dia(0), agrupar: 'DIA' });
    expect(porDia.status).toBe(400);
    const porMes = await comoGerente
      .get(`${API}/relatorios/vendas`)
      .query({ de: dia(400), ate: dia(0), agrupar: 'MES' });
    expect(porMes.status).toBe(200);
    const semData = await comoGerente.get(`${API}/relatorios/movimento`);
    expect(semData.status).toBe(400);
  });
});
