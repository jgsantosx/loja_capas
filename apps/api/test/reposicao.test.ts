import { randomUUID } from 'node:crypto';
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
/** O mesmo gerente, operando na L02 (loja só do teste de "alertas refletem cada movimentação"). */
let comoGerenteL02: Agente;
let comoVendedor: Agente;
let comoOutraEmpresa: Agente;

const id = { capinhas: '', preto: '', iphone13: '', pix: '', fornecedorA: '', fornecedorB: '' };
let contador = 0;

interface ItemReposicao {
  variacao: { id: string; sku: string; descricao: string };
  situacao: 'SEM_ESTOQUE' | 'BAIXO';
  saldo: number;
  minimo: number | null;
  maximo: number | null;
  vendidos: number;
  diasMedia: number;
  mediaDiaria: number;
  diasRestantes: number | null;
  sugestao: number;
  criterio: string;
  fornecedor: { id: string; nome: string; telefone: string | null } | null;
  codigoFornecedor: string | null;
  saldoOutrasLojas: number;
  ultimoCusto: number | null;
}

/** Produto com uma variação (preço 49,90), sem estoque. */
async function novoItem(extra: Record<string, unknown> = {}): Promise<string> {
  const r = await comoGerente.post(`${API}/produtos`).send({
    nome: `Capinha Repor ${++contador}`,
    categoriaId: id.capinhas,
    precoVenda: 4990,
    variacoes: [{ corId: id.preto, compatibilidades: [{ modeloAparelhoId: id.iphone13 }] }],
    ...extra,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.variacoes[0].id as string;
}

async function entrada(
  agente: Agente,
  variacaoId: string,
  quantidade: number,
  extra: Record<string, unknown> = {},
) {
  const r = await agente
    .post(`${API}/entradas`)
    .send({ itens: [{ variacaoId, quantidade, custoUnitario: 1500 }], ...extra });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

async function vender(agente: Agente, variacaoId: string, quantidade: number): Promise<string> {
  const r = await agente.post(`${API}/vendas`).send({
    chaveIdempotencia: randomUUID(),
    itens: [{ variacaoId, quantidade, precoUnitario: 4990 }],
    pagamentos: [{ formaPagamentoId: id.pix, valor: quantidade * 4990 }],
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

async function limites(
  agente: Agente,
  itens: { variacaoId: string; minimo: number | null; maximo: number | null }[],
) {
  const r = await agente.put(`${API}/reposicao/minimo-maximo`).send({ itens });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.alterados as number;
}

/** O item no painel da loja do agente (ou `undefined` se não está em alerta). */
async function noPainel(agente: Agente, variacaoId: string): Promise<ItemReposicao | undefined> {
  const r = await agente.get(`${API}/reposicao`).query({ porPagina: 100 });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return (r.body.itens as ItemReposicao[]).find((i) => i.variacao.id === variacaoId);
}

/** Leva a primeira movimentação e as vendas do item para `dias` atrás (só no banco de teste). */
async function envelhecer(variacaoId: string, dias: number, vendaId?: string) {
  await amb.banco.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(sql`update movimentacoes set ocorrido_em = now() - make_interval(days => ${dias}::int)
      where variacao_id = ${variacaoId}
        and id = (select id from movimentacoes where variacao_id = ${variacaoId} order by id limit 1)`);
    if (vendaId) {
      await tx.execute(
        sql`update vendas set criado_em = now() - make_interval(days => ${dias}::int) where id = ${vendaId}`,
      );
    }
  });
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
  }
  for (const c of (await comoGerente.get(`${API}/cores`)).body) {
    if (c.nome === 'Preto') id.preto = c.id;
  }
  const m = await comoGerente.get(`${API}/aparelhos/modelos`).query({ busca: 'iPhone 13' });
  id.iphone13 = m.body.itens.find((x: { nome: string }) => x.nome === 'iPhone 13').id;
  for (const f of (await comoGerente.get(`${API}/formas-pagamento`)).body) {
    if (f.tipo === 'PIX') id.pix = f.id;
  }
  const a = await comoGerente.post(`${API}/fornecedores`).send({
    razaoSocial: 'Atacado de Capas Ltda',
    nomeFantasia: 'Atacado A',
    telefone: '1133334444',
  });
  expect(a.status, JSON.stringify(a.body)).toBe(201);
  id.fornecedorA = a.body.id;
  const b = await comoGerente.post(`${API}/fornecedores`).send({ razaoSocial: 'Bazar B' });
  id.fornecedorB = b.body.id;
});
afterAll(() => amb.fechar());

describe('critério da fase: os alertas refletem cada movimentação', () => {
  it('entrada, venda, cancelamento, saída e inventário mudam o painel na hora', async () => {
    // A L02 só é usada aqui: o resumo conta exatamente este item.
    const v = await novoItem();
    const resumo = async () => (await comoGerenteL02.get(`${API}/reposicao/resumo`)).body;
    const situacao = async () => (await noPainel(comoGerenteL02, v))?.situacao ?? null;

    // Item que a loja nunca trabalhou não é alerta.
    expect(await resumo()).toEqual({ semEstoque: 0, baixo: 0 });

    // Mínimo e máximo definidos, sem saldo: sem estoque, sugere até o máximo.
    await limites(comoGerenteL02, [{ variacaoId: v, minimo: 3, maximo: 10 }]);
    expect(await resumo()).toEqual({ semEstoque: 1, baixo: 0 });
    expect(await noPainel(comoGerenteL02, v)).toMatchObject({
      situacao: 'SEM_ESTOQUE',
      saldo: 0,
      sugestao: 10,
      criterio: 'MAXIMO',
      diasRestantes: 0,
    });

    await entrada(comoGerenteL02, v, 5);
    expect(await situacao()).toBeNull();
    expect(await resumo()).toEqual({ semEstoque: 0, baixo: 0 });

    const venda = await vender(comoGerenteL02, v, 2);
    expect(await noPainel(comoGerenteL02, v)).toMatchObject({
      situacao: 'BAIXO',
      saldo: 3,
      sugestao: 7,
      vendidos: 2,
    });
    expect(await resumo()).toEqual({ semEstoque: 0, baixo: 1 });

    const cancelada = await comoGerenteL02
      .post(`${API}/vendas/${venda}/cancelar`)
      .send({ motivo: 'Cliente desistiu' });
    expect(cancelada.status, JSON.stringify(cancelada.body)).toBe(200);
    expect(await situacao()).toBeNull();

    const saida = await comoGerenteL02
      .post(`${API}/saidas`)
      .send({ motivo: 'AVARIA', itens: [{ variacaoId: v, quantidade: 5 }] });
    expect(saida.status, JSON.stringify(saida.body)).toBe(201);
    expect(await situacao()).toBe('SEM_ESTOQUE');
    expect(await resumo()).toEqual({ semEstoque: 1, baixo: 0 });

    await comoGerenteL02
      .post(`${API}/saidas/${saida.body.id}/cancelar`)
      .send({ motivo: 'Lançada errado' });
    expect(await situacao()).toBeNull();

    const inv = await comoGerenteL02.post(`${API}/inventarios`).send({});
    await comoGerenteL02
      .put(`${API}/inventarios/${inv.body.id}/itens`)
      .send({ itens: [{ variacaoId: v, quantidade: 1 }] });
    const fim = await comoGerenteL02.post(`${API}/inventarios/${inv.body.id}/finalizar`);
    expect(fim.status, JSON.stringify(fim.body)).toBe(200);
    expect(await noPainel(comoGerenteL02, v)).toMatchObject({ situacao: 'BAIXO', saldo: 1 });

    await entrada(comoGerenteL02, v, 9);
    expect(await situacao()).toBeNull();
    expect(await resumo()).toEqual({ semEstoque: 0, baixo: 0 });

    // A outra loja não é afetada: na L01 o item continua fora do painel.
    expect(await noPainel(comoGerente, v)).toBeUndefined();
  });
});

describe('o que entra no painel (R2)', () => {
  it('só itens ativos, já trabalhados na loja, sem estoque ou até o mínimo', async () => {
    const semMinimo = await novoItem();
    await entrada(comoGerente, semMinimo, 1);
    const acimaDoMinimo = await novoItem();
    await entrada(comoGerente, acimaDoMinimo, 4);
    const noMinimo = await novoItem();
    await entrada(comoGerente, noMinimo, 3);
    const minimoZero = await novoItem();
    await entrada(comoGerente, minimoZero, 1);
    const zerado = await novoItem();
    await entrada(comoGerente, zerado, 1);
    await vender(comoGerente, zerado, 1);
    const naoTrabalha = await novoItem();
    const varInativa = await novoItem();
    const prodInativo = await novoItem();
    await limites(comoGerente, [
      { variacaoId: acimaDoMinimo, minimo: 3, maximo: null },
      { variacaoId: noMinimo, minimo: 3, maximo: null },
      { variacaoId: minimoZero, minimo: 0, maximo: null },
      // Máximo 0: a loja não trabalha com o item; não é alerta nem sem saldo.
      { variacaoId: naoTrabalha, minimo: null, maximo: 0 },
      { variacaoId: varInativa, minimo: 2, maximo: null },
      { variacaoId: prodInativo, minimo: 2, maximo: null },
    ]);
    expect(await noPainel(comoGerente, varInativa)).toMatchObject({ situacao: 'SEM_ESTOQUE' });

    await comoGerente.patch(`${API}/variacoes/${varInativa}`).send({ ativo: false });
    const produto = (await comoGerente.get(`${API}/variacoes/${prodInativo}`)).body.produto.id;
    await comoGerente.patch(`${API}/produtos/${produto}`).send({ ativo: false });

    expect(await noPainel(comoGerente, semMinimo)).toBeUndefined();
    expect(await noPainel(comoGerente, acimaDoMinimo)).toBeUndefined();
    expect(await noPainel(comoGerente, noMinimo)).toMatchObject({ situacao: 'BAIXO', saldo: 3 });
    expect(await noPainel(comoGerente, minimoZero)).toBeUndefined();
    expect(await noPainel(comoGerente, zerado)).toMatchObject({ situacao: 'SEM_ESTOQUE' });
    expect(await noPainel(comoGerente, naoTrabalha)).toBeUndefined();
    expect(await noPainel(comoGerente, varInativa)).toBeUndefined();
    expect(await noPainel(comoGerente, prodInativo)).toBeUndefined();
  });
});

describe('sugestão de compra (R3) e prioridade (R4)', () => {
  it('média das vendas da janela: sem vendas antigas nem canceladas', async () => {
    const v = await novoItem();
    await entrada(comoGerente, v, 20);
    const antiga = await vender(comoGerente, v, 5);
    await envelhecer(v, 45, antiga);
    const cancelada = await vender(comoGerente, v, 4);
    await comoGerente.post(`${API}/vendas/${cancelada}/cancelar`).send({ motivo: 'Erro' });
    await vender(comoGerente, v, 9);
    await vender(comoGerente, v, 5);
    // Saldo 20 − 5 − 9 − 5 = 1; mínimo 2; 14 vendidos em 30 dias.
    await limites(comoGerente, [{ variacaoId: v, minimo: 2, maximo: null }]);
    expect(await noPainel(comoGerente, v)).toMatchObject({
      situacao: 'BAIXO',
      saldo: 1,
      vendidos: 14,
      diasMedia: 30,
      mediaDiaria: 0.47,
      // 1 unidade a 14 por 30 dias → 2 dias
      diasRestantes: 2,
      // 14/30 × 30 dias + 2 − 1 = 15
      sugestao: 15,
      criterio: 'VENDAS',
    });

    // Cobertura de 45 dias: 14/30 × 45 = 21 + 1 = 22.
    const admin = await criarUsuario(amb.banco, { empresaId: empresa.empresaId, papel: 'ADMIN' });
    const comoAdmin = await amb.logar(admin.email);
    await comoAdmin.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[0] });
    const cfg = await comoAdmin
      .patch(`${API}/empresa`)
      .send({ configuracoes: { diasCoberturaReposicao: 45 } });
    expect(cfg.status, JSON.stringify(cfg.body)).toBe(200);
    try {
      const lista = await comoGerente.get(`${API}/reposicao`).query({ busca: 'Capinha Repor' });
      expect(lista.body.parametros).toEqual({ diasCobertura: 45, janelaDias: 30 });
      expect(await noPainel(comoGerente, v)).toMatchObject({ sugestao: 22 });
    } finally {
      await comoAdmin
        .patch(`${API}/empresa`)
        .send({ configuracoes: { diasCoberturaReposicao: 30 } });
    }
  });

  it('item novo: média pelos dias desde que chegou (no mínimo 7)', async () => {
    const v = await novoItem();
    await entrada(comoGerente, v, 6);
    await vender(comoGerente, v, 5);
    await limites(comoGerente, [{ variacaoId: v, minimo: 1, maximo: null }]);
    // Chegou hoje: 5 vendidos em 7 dias → 5/7 × 30 = 21,4 + 1 − 1 → 22.
    expect(await noPainel(comoGerente, v)).toMatchObject({
      diasMedia: 7,
      sugestao: 22,
      criterio: 'VENDAS',
    });
    await envelhecer(v, 12);
    // Há 12 dias e alguns segundos: dia começado conta, 13 dias. 5/13 × 30 = 11,5 → 12.
    expect(await noPainel(comoGerente, v)).toMatchObject({ diasMedia: 13, sugestao: 12 });
  });

  it('sem máximo e sem vendas: dobro do mínimo; máximo tem preferência', async () => {
    const v = await novoItem();
    await entrada(comoGerente, v, 1);
    await limites(comoGerente, [{ variacaoId: v, minimo: 3, maximo: null }]);
    expect(await noPainel(comoGerente, v)).toMatchObject({
      sugestao: 5,
      criterio: 'MINIMO',
      diasRestantes: null,
      vendidos: 0,
    });
    await limites(comoGerente, [{ variacaoId: v, minimo: 3, maximo: 12 }]);
    expect(await noPainel(comoGerente, v)).toMatchObject({ sugestao: 11, criterio: 'MAXIMO' });
  });

  it('ordem: o que acaba primeiro vem antes; sem previsão por último', async () => {
    const termo = `Prioridade ${randomUUID().slice(0, 6)}`;
    const criar = async (sufixo: string) => {
      const r = await comoGerente.post(`${API}/produtos`).send({
        nome: `${termo} ${sufixo}`,
        categoriaId: id.capinhas,
        precoVenda: 4990,
        variacoes: [{ corId: id.preto, compatibilidades: [{ modeloAparelhoId: id.iphone13 }] }],
      });
      return r.body.variacoes[0].id as string;
    };
    const parado = await criar('parado'); // saldo 2, mínimo 2, nada vendido
    await entrada(comoGerente, parado, 2);
    const lento = await criar('lento'); // saldo 2, 1 vendido → 14 dias
    await entrada(comoGerente, lento, 3);
    await vender(comoGerente, lento, 1);
    const rapido = await criar('rapido'); // saldo 2, 5 vendidos → 2 dias
    await entrada(comoGerente, rapido, 7);
    await vender(comoGerente, rapido, 5);
    const acabou = await criar('acabou'); // saldo 0, 1 vendido
    await entrada(comoGerente, acabou, 1);
    await vender(comoGerente, acabou, 1);
    const acabouVendendoMais = await criar('acabou mais'); // saldo 0, 3 vendidos
    await entrada(comoGerente, acabouVendendoMais, 3);
    await vender(comoGerente, acabouVendendoMais, 3);
    await limites(
      comoGerente,
      [parado, lento, rapido].map((variacaoId) => ({ variacaoId, minimo: 2, maximo: null })),
    );

    const r = await comoGerente.get(`${API}/reposicao`).query({ busca: termo });
    expect(r.body.itens.map((i: ItemReposicao) => i.variacao.id)).toEqual([
      acabouVendendoMais,
      acabou,
      rapido,
      lento,
      parado,
    ]);
    expect(r.body.resumo).toEqual({ semEstoque: 2, baixo: 3 });
    const baixos = await comoGerente
      .get(`${API}/reposicao`)
      .query({ busca: termo, situacao: 'BAIXO', porPagina: 2, pagina: 2 });
    expect(baixos.body).toMatchObject({ total: 3, pagina: 2, resumo: { semEstoque: 2, baixo: 3 } });
    expect(baixos.body.itens.map((i: ItemReposicao) => i.variacao.id)).toEqual([parado]);
  });
});

describe('sugestão por fornecedor', () => {
  it('principal do produto, senão o da última entrada; lista de compra com custo', async () => {
    const termo = `Fornecedor ${randomUUID().slice(0, 6)}`;
    const comPrincipal = await novoItem({
      nome: `${termo} principal`,
      fornecedores: [
        { fornecedorId: id.fornecedorB, codigoFornecedor: 'B-1' },
        { fornecedorId: id.fornecedorA, codigoFornecedor: 'A-77', principal: true },
      ],
    });
    const pelaEntrada = await novoItem({ nome: `${termo} entrada` });
    const semFornecedor = await novoItem({ nome: `${termo} sem` });
    await entrada(comoGerente, comPrincipal, 1, { fornecedorId: id.fornecedorB });
    await entrada(comoGerente, pelaEntrada, 1, { fornecedorId: id.fornecedorB });
    await entrada(comoGerente, pelaEntrada, 1, { fornecedorId: id.fornecedorA });
    await entrada(comoGerente, semFornecedor, 1);
    await limites(
      comoGerente,
      [comPrincipal, pelaEntrada, semFornecedor].map((variacaoId) => ({
        variacaoId,
        minimo: 2,
        maximo: 6,
      })),
    );

    expect(await noPainel(comoGerente, comPrincipal)).toMatchObject({
      fornecedor: { id: id.fornecedorA, nome: 'Atacado A', telefone: '1133334444' },
      codigoFornecedor: 'A-77',
      sugestao: 5,
      ultimoCusto: 1500,
    });
    expect(await noPainel(comoGerente, pelaEntrada)).toMatchObject({
      fornecedor: { id: id.fornecedorA },
      codigoFornecedor: null,
      sugestao: 4,
    });
    expect(await noPainel(comoGerente, semFornecedor)).toMatchObject({ fornecedor: null });

    const deA = await comoGerente
      .get(`${API}/reposicao`)
      .query({ busca: termo, fornecedorId: id.fornecedorA });
    expect(deA.body.total).toBe(2);
    const semNenhum = await comoGerente
      .get(`${API}/reposicao`)
      .query({ busca: termo, fornecedorId: 'NENHUM' });
    expect(semNenhum.body.itens.map((i: ItemReposicao) => i.variacao.id)).toEqual([semFornecedor]);

    const compra = await comoGerente
      .get(`${API}/reposicao/compra`)
      .query({ fornecedorId: id.fornecedorA });
    expect(compra.status, JSON.stringify(compra.body)).toBe(200);
    const meus = compra.body.itens.filter((i: ItemReposicao) =>
      [comPrincipal, pelaEntrada].includes(i.variacao.id),
    );
    expect(meus.map((i: ItemReposicao) => i.sugestao).sort()).toEqual([4, 5]);
    expect(compra.body.fornecedor).toMatchObject({ nome: 'Atacado A' });
    expect(compra.body.itens.every((i: ItemReposicao) => i.sugestao > 0)).toBe(true);

    const grupos = await comoGerente.get(`${API}/reposicao/fornecedores`);
    expect(grupos.status).toBe(200);
    const grupoA = grupos.body.find(
      (g: { fornecedor: { id: string } | null }) => g.fornecedor?.id === id.fornecedorA,
    );
    expect(grupoA.itens).toBe(compra.body.itens.length);
    expect(grupoA.unidades).toBe(
      compra.body.itens.reduce((s: number, i: ItemReposicao) => s + i.sugestao, 0),
    );
    expect(grupoA.valorEstimado).toBe(grupoA.unidades * 1500);
    // "Sem fornecedor" fica por último.
    expect(grupos.body.at(-1).fornecedor).toBeNull();

    // Vendedor vê o painel, mas sem custo e sem o contato do fornecedor.
    const doVendedor = await noPainel(comoVendedor, comPrincipal);
    expect(doVendedor).toMatchObject({
      ultimoCusto: null,
      fornecedor: { nome: 'Atacado A', telefone: null },
    });
    const gruposVendedor = await comoVendedor.get(`${API}/reposicao/fornecedores`);
    expect(gruposVendedor.body[0].valorEstimado).toBeNull();
  });

  it('mostra o saldo nas outras lojas', async () => {
    const v = await novoItem();
    await entrada(comoGerente, v, 1);
    await limites(comoGerente, [{ variacaoId: v, minimo: 2, maximo: null }]);
    await entrada(comoGerenteL02, v, 4);
    expect(await noPainel(comoGerente, v)).toMatchObject({ saldo: 1, saldoOutrasLojas: 4 });
    // E, na L02, o item não aparece (saldo 4 sem mínimo lá).
    expect(await noPainel(comoGerenteL02, v)).toBeUndefined();
  });
});

describe('mínimo e máximo em massa (R1)', () => {
  it('grava só o que mudou, por loja, com auditoria', async () => {
    const [a, b, c] = [await novoItem(), await novoItem(), await novoItem()];
    await entrada(comoGerente, a, 5);
    expect(
      await limites(comoGerente, [
        { variacaoId: a, minimo: 2, maximo: 8 },
        { variacaoId: b, minimo: 1, maximo: null },
        { variacaoId: c, minimo: null, maximo: null },
      ]),
    ).toBe(2); // c não tinha nada e continua sem nada
    expect(
      await limites(comoGerente, [
        { variacaoId: a, minimo: 2, maximo: 8 },
        { variacaoId: b, minimo: 2, maximo: null },
      ]),
    ).toBe(1);

    const saldos = (await comoGerente.get(`${API}/estoque/variacoes/${a}`)).body.lojas;
    expect(saldos.find((l: { loja: { codigo: string } }) => l.loja.codigo === 'L01')).toMatchObject(
      { quantidade: 5, minimo: 2, maximo: 8 },
    );
    expect(saldos.find((l: { loja: { codigo: string } }) => l.loja.codigo === 'L02')).toMatchObject(
      { minimo: null, maximo: null },
    );

    // O catálogo traz mínimo/máximo e filtra estoque baixo e sem mínimo.
    const cat = await comoGerente
      .get(`${API}/variacoes`)
      .query({ busca: 'Capinha Repor', porPagina: 100 });
    const itemA = cat.body.itens.find((i: { id: string }) => i.id === a);
    expect(itemA.estoque).toMatchObject({ quantidade: 5, minimo: 2, maximo: 8 });
    await vender(comoGerente, a, 3);
    const baixo = await comoGerente
      .get(`${API}/variacoes`)
      .query({ busca: 'Capinha Repor', estoque: 'BAIXO', porPagina: 100 });
    expect(baixo.body.itens.map((i: { id: string }) => i.id)).toContain(a);
    expect(baixo.body.itens.map((i: { id: string }) => i.id)).not.toContain(b);
    const semMinimo = await comoGerente
      .get(`${API}/variacoes`)
      .query({ busca: 'Capinha Repor', estoque: 'SEM_MINIMO', porPagina: 100 });
    const ids = semMinimo.body.itens.map((i: { id: string }) => i.id);
    expect(ids).toContain(c);
    expect(ids).not.toContain(a);

    const { rows } = await amb.banco.execute<{ antes: unknown; depois: unknown }>(
      sql`select antes, depois from auditoria
          where empresa_id = ${empresa.empresaId} and entidade = 'estoque_minimo_maximo'
          order by criado_em desc limit 1`,
    );
    const skuB = (await comoGerente.get(`${API}/variacoes/${b}`)).body.sku;
    expect(rows[0]).toEqual({
      antes: { itens: [{ sku: skuB, minimo: 1, maximo: null }] },
      depois: { itens: [{ sku: skuB, minimo: 2, maximo: null }] },
    });
  });

  it('recusa máximo menor que o mínimo, item de outra empresa e vendedor', async () => {
    const a = await novoItem();
    const menor = await comoGerente
      .put(`${API}/reposicao/minimo-maximo`)
      .send({ itens: [{ variacaoId: a, minimo: 5, maximo: 2 }] });
    expect(menor.status).toBe(400);

    const deFora = await comoOutraEmpresa
      .put(`${API}/reposicao/minimo-maximo`)
      .send({ itens: [{ variacaoId: a, minimo: 1, maximo: 2 }] });
    expect(deFora.status).not.toBe(200);
    expect(deFora.body.erro.codigo).toMatch(/VARIACAO_INVALIDA|LOJA_NAO_SELECIONADA/);

    const vendedor = await comoVendedor
      .put(`${API}/reposicao/minimo-maximo`)
      .send({ itens: [{ variacaoId: a, minimo: 1, maximo: 2 }] });
    expect(vendedor.status).toBe(403);

    // Nada foi gravado.
    const { rows } = await amb.banco.execute<{ n: number }>(
      sql`select count(*)::int as n from estoques where variacao_id = ${a}`,
    );
    expect(rows[0]!.n).toBe(0);
  });

  it('outra empresa não vê o painel desta', async () => {
    const r = await comoOutraEmpresa.get(`${API}/reposicao/resumo`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ semEstoque: 0, baixo: 0 });
  });
});
