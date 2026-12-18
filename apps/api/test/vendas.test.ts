import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { VendasService } from '../src/modulos/vendas/vendas.service.js';
import {
  API,
  type Agente,
  type Ambiente,
  criarAmbiente,
  criarEmpresa,
  criarUsuario,
  type EmpresaTeste,
  SENHA_PADRAO,
} from './ambiente.js';

let amb: Ambiente;
let empresa: EmpresaTeste;
let comoAdmin: Agente;
/** Gerente das duas lojas, operando na L01. */
let comoGerente: Agente;
let comoGerenteL02: Agente;
let comoVendedor: Agente;
let comoVendedor2: Agente;
let comoOutraEmpresa: Agente;
const pessoa = { gerente: { id: '', email: '' }, gerenteSoL02: { id: '', email: '' } };
let emailVendedor2 = '';

const id = { capinhas: '', preto: '', branco: '', azul: '', iphone13: '' };
const forma = {} as Record<'DINHEIRO' | 'PIX' | 'DEBITO' | 'CREDITO', string>;
let contador = 0;

/** Produto com uma variação por cor, preço 49,90, e estoque inicial (custo 15,00) na L01. */
async function novoProduto(estoqueInicial = 10, cores = [id.preto]): Promise<string[]> {
  const r = await comoGerente.post(`${API}/produtos`).send({
    nome: `Capinha Venda ${++contador}`,
    categoriaId: id.capinhas,
    precoVenda: 4990,
    variacoes: cores.map((corId) => ({
      corId,
      compatibilidades: [{ modeloAparelhoId: id.iphone13 }],
    })),
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const ids = r.body.variacoes.map((v: { id: string }) => v.id) as string[];
  if (estoqueInicial > 0) {
    const e = await comoGerente.post(`${API}/entradas`).send({
      itens: ids.map((variacaoId) => ({
        variacaoId,
        quantidade: estoqueInicial,
        custoUnitario: 1500,
      })),
    });
    expect(e.status, JSON.stringify(e.body)).toBe(201);
  }
  return ids;
}

interface ItemPedido {
  variacaoId: string;
  quantidade: number;
  precoUnitario?: number;
  descontoItem?: number;
}

/** Monta o pedido; sem pagamentos informados, paga tudo no Pix. */
function pedido(itens: ItemPedido[], extra: Record<string, unknown> = {}) {
  const comPreco = itens.map((i) => ({ precoUnitario: 4990, ...i }));
  const total =
    comPreco.reduce((a, i) => a + i.quantidade * i.precoUnitario - (i.descontoItem ?? 0), 0) -
    ((extra.descontoGeral as number | undefined) ?? 0);
  return {
    chaveIdempotencia: randomUUID(),
    itens: comPreco,
    pagamentos: [{ formaPagamentoId: forma.PIX, valor: total }],
    ...extra,
  };
}

function vender(agente: Agente, corpo: Record<string, unknown>) {
  return agente.post(`${API}/vendas`).send(corpo);
}

async function saldo(variacaoId: string, loja = 'L01'): Promise<number> {
  const r = await comoGerente.get(`${API}/estoque/variacoes/${variacaoId}`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.lojas.find((l: { loja: { codigo: string } }) => l.loja.codigo === loja).quantidade;
}

async function autorizar(
  agente: Agente,
  acoes: string[],
  email = pessoa.gerente.email,
  senha = SENHA_PADRAO,
) {
  return agente.post(`${API}/autorizacoes`).send({ email, senha, acoes });
}

async function contarVendas(): Promise<number> {
  const { rows } = await amb.banco.execute<{ n: number }>(
    sql`select count(*)::int as n from vendas where empresa_id = ${empresa.empresaId}`,
  );
  return rows[0]!.n;
}

beforeAll(async () => {
  amb = await criarAmbiente();
  empresa = await criarEmpresa(amb.banco, { lojas: ['L01', 'L02'] });
  const admin = await criarUsuario(amb.banco, { empresaId: empresa.empresaId, papel: 'ADMIN' });
  const gerente = await criarUsuario(amb.banco, {
    empresaId: empresa.empresaId,
    papel: 'GERENTE',
    lojaIds: empresa.lojaIds,
  });
  pessoa.gerente = gerente;
  pessoa.gerenteSoL02 = await criarUsuario(amb.banco, {
    empresaId: empresa.empresaId,
    papel: 'GERENTE',
    lojaIds: [empresa.lojaIds[1]!],
  });
  const vendedor = await criarUsuario(amb.banco, {
    empresaId: empresa.empresaId,
    papel: 'VENDEDOR',
    lojaIds: [empresa.lojaIds[0]!],
  });
  const vendedor2 = await criarUsuario(amb.banco, {
    empresaId: empresa.empresaId,
    papel: 'VENDEDOR',
    lojaIds: [empresa.lojaIds[0]!],
  });
  emailVendedor2 = vendedor2.email;
  const outra = await criarEmpresa(amb.banco, { nome: 'Outra' });
  const admOutra = await criarUsuario(amb.banco, { empresaId: outra.empresaId, papel: 'ADMIN' });

  comoAdmin = await amb.logar(admin.email);
  await comoAdmin.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[0] });
  comoGerente = await amb.logar(gerente.email);
  await comoGerente.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[0] });
  comoGerenteL02 = await amb.logar(gerente.email);
  await comoGerenteL02.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[1] });
  comoVendedor = await amb.logar(vendedor.email);
  comoVendedor2 = await amb.logar(vendedor2.email);
  comoOutraEmpresa = await amb.logar(admOutra.email);

  for (const c of (await comoGerente.get(`${API}/categorias`)).body) {
    if (c.nome === 'Capinhas') id.capinhas = c.id;
  }
  for (const c of (await comoGerente.get(`${API}/cores`)).body) {
    if (c.nome === 'Preto') id.preto = c.id;
    if (c.nome === 'Branco') id.branco = c.id;
    if (c.nome === 'Azul') id.azul = c.id;
  }
  const m = await comoGerente.get(`${API}/aparelhos/modelos`).query({ busca: 'iPhone 13' });
  id.iphone13 = m.body.itens.find((x: { nome: string }) => x.nome === 'iPhone 13').id;
  for (const f of (await comoGerente.get(`${API}/formas-pagamento`)).body) {
    forma[f.tipo as keyof typeof forma] = f.id;
  }
});
afterAll(() => amb.fechar());

describe('formas de pagamento', () => {
  it('a empresa já começa com dinheiro, Pix, débito e crédito; gerente cadastra outras', async () => {
    const lista = await comoVendedor.get(`${API}/formas-pagamento`);
    expect(lista.status).toBe(200);
    expect(lista.body.map((f: { nome: string }) => f.nome)).toEqual([
      'Dinheiro',
      'Pix',
      'Cartão de débito',
      'Cartão de crédito',
    ]);
    const negado = await comoVendedor
      .post(`${API}/formas-pagamento`)
      .send({ nome: 'Vale', tipo: 'OUTROS' });
    expect(negado.status).toBe(403);

    const vale = await comoGerente
      .post(`${API}/formas-pagamento`)
      .send({ nome: 'Vale-presente', tipo: 'OUTROS' });
    expect(vale.status, JSON.stringify(vale.body)).toBe(201);
    const repetida = await comoGerente
      .post(`${API}/formas-pagamento`)
      .send({ nome: 'VALE PRESENTE', tipo: 'OUTROS' });
    expect(repetida.status).toBe(201); // "Vale-presente" ≠ "VALE PRESENTE" (hífen)
    const igual = await comoGerente
      .post(`${API}/formas-pagamento`)
      .send({ nome: 'vale-presente', tipo: 'OUTROS' });
    expect(igual.status).toBe(409);
    expect(igual.body.erro.mensagem).toMatch(/forma de pagamento/);

    // Desativada: some da tela de venda e não é aceita.
    await comoGerente.patch(`${API}/formas-pagamento/${vale.body.id}`).send({ ativo: false });
    const parametros = await comoVendedor.get(`${API}/vendas/parametros`);
    expect(parametros.body.formasPagamento.map((f: { id: string }) => f.id)).not.toContain(
      vale.body.id,
    );
    const [v] = await novoProduto(1);
    const r = await vender(
      comoVendedor,
      pedido([{ variacaoId: v!, quantidade: 1 }], {
        pagamentos: [{ formaPagamentoId: vale.body.id, valor: 4990 }],
      }),
    );
    expect(r.status).toBe(422);
    expect(r.body.erro.codigo).toBe('FORMA_PAGAMENTO_INATIVA');
  });

  it('parâmetros da tela: limite de desconto do vendedor; gerente sem limite', async () => {
    const v = await comoVendedor.get(`${API}/vendas/parametros`);
    expect(v.body).toMatchObject({ descontoMaximoPct: 10, permiteAutorizarNegativo: true });
    const g = await comoGerente.get(`${API}/vendas/parametros`);
    expect(g.body.descontoMaximoPct).toBeNull();
  });
});

describe('finalização (V1, V3, V7)', () => {
  it('baixa o estoque, grava preço e custo do momento e numera por loja', async () => {
    const [a, b] = await novoProduto(10, [id.preto, id.branco]);
    const r = await vender(
      comoVendedor,
      pedido([
        { variacaoId: a!, quantidade: 2 },
        { variacaoId: b!, quantidade: 1 },
      ]),
    );
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({
      status: 'FINALIZADA',
      subtotal: 14_970,
      descontoTotal: 0,
      total: 14_970,
      troco: 0,
      quantidadeItens: 2,
      quantidadeUnidades: 3,
      formasPagamento: 'Pix',
      descontoAutorizadoPor: null,
      negativoAutorizadoPor: null,
    });
    expect(r.body.itens[0]).toMatchObject({ quantidade: 2, precoUnitario: 4990, total: 9980 });
    // Vendedor não vê custo; gerente vê o custo médio do momento.
    expect(r.body.itens[0].custoUnitario).toBeNull();
    expect(r.body.custoTotal).toBeNull();
    const comoG = await comoGerente.get(`${API}/vendas/${r.body.id}`);
    expect(comoG.body.itens[0].custoUnitario).toBe(1500);
    expect(comoG.body.custoTotal).toBe(4500);

    expect(await saldo(a!)).toBe(8);
    expect(await saldo(b!)).toBe(9);
    const extrato = await comoGerente.get(`${API}/estoque/variacoes/${a}/movimentacoes`);
    expect(extrato.body.itens[0]).toMatchObject({
      tipo: 'VENDA',
      quantidade: -2,
      saldoApos: 8,
      custoUnitario: 1500,
      origem: { tipo: 'VENDA', numero: r.body.numero, descricao: `Venda ${r.body.numero}` },
    });

    const r2 = await vender(comoGerente, pedido([{ variacaoId: a!, quantidade: 1 }]));
    expect(r2.body.numero).toBe(r.body.numero + 1);
    // Na outra loja a numeração é própria.
    await comoGerenteL02
      .post(`${API}/entradas`)
      .send({ itens: [{ variacaoId: a!, quantidade: 5, custoUnitario: 1000 }] });
    const l02 = await vender(comoGerenteL02, pedido([{ variacaoId: a!, quantidade: 1 }]));
    expect(l02.status, JSON.stringify(l02.body)).toBe(201);
    expect(l02.body.numero).toBe(1);
    expect(await saldo(a!, 'L02')).toBe(4);
    // A venda de uma loja não aparece na outra.
    expect((await comoGerenteL02.get(`${API}/vendas/${r.body.id}`)).status).toBe(404);
    expect((await comoOutraEmpresa.get(`${API}/vendas/${r.body.id}`)).status).toBe(404);
  });

  it('usa o preço da variação quando ela tem preço próprio', async () => {
    const [v] = await novoProduto(5);
    await comoGerente.patch(`${API}/variacoes/${v}`).send({ precoVenda: 5990 });
    const r = await vender(
      comoVendedor,
      pedido([{ variacaoId: v!, quantidade: 1, precoUnitario: 5990 }]),
    );
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.total).toBe(5990);
  });

  it('preço alterado enquanto a venda estava aberta: recusa sem gravar nada', async () => {
    const [v] = await novoProduto(5);
    const produto = (await comoGerente.get(`${API}/variacoes/${v}`)).body.produto.id;
    await comoGerente.patch(`${API}/produtos/${produto}`).send({ precoVenda: 5490 });
    const antes = await contarVendas();
    const r = await vender(comoVendedor, pedido([{ variacaoId: v!, quantidade: 1 }]));
    expect(r.status).toBe(409);
    expect(r.body.erro.codigo).toBe('PRECO_ALTERADO');
    expect(r.body.erro.mensagem).toMatch(/R\$\s49,90 para R\$\s54,90/);
    expect(r.body.erro.detalhes.itens[0]).toMatchObject({ precoAnterior: 4990, precoAtual: 5490 });
    expect(await contarVendas()).toBe(antes);
    expect(await saldo(v!)).toBe(5);
  });

  it('valida itens: repetido, quantidade e SKU de outra empresa', async () => {
    const [v] = await novoProduto(5);
    const repetido = await vender(
      comoVendedor,
      pedido([
        { variacaoId: v!, quantidade: 1 },
        { variacaoId: v!, quantidade: 1 },
      ]),
    );
    expect(repetido.status).toBe(400);
    const zero = await vender(comoVendedor, pedido([{ variacaoId: v!, quantidade: 0 }]));
    expect(zero.status).toBe(400);
    const outra = await vender(comoOutraEmpresa, pedido([{ variacaoId: v!, quantidade: 1 }]));
    expect(outra.status).toBe(422);
  });
});

describe('descontos (V4 e decisão 10)', () => {
  it('desconto por item e geral, rateado entre os itens', async () => {
    const [a, b] = await novoProduto(10, [id.preto, id.branco]);
    const r = await vender(
      comoGerente,
      pedido(
        [
          { variacaoId: a!, quantidade: 2, descontoItem: 980 }, // 9980 − 980 = 9000
          { variacaoId: b!, quantidade: 1 }, // 4990
        ],
        { descontoGeral: 1000 },
      ),
    );
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({
      subtotal: 14_970,
      descontoItens: 980,
      descontoGeral: 1000,
      descontoTotal: 1980,
      total: 12_990,
    });
    // 1000 rateado sobre 9000 e 4990: 643 e 357.
    expect(r.body.itens.map((i: { descontoRateado: number }) => i.descontoRateado)).toEqual([
      643, 357,
    ]);
    expect(r.body.itens.map((i: { total: number }) => i.total)).toEqual([8357, 4633]);
    // Gerente não tem limite: fica registrado que foi ele quem deu o desconto acima do limite.
    expect(r.body.descontoAutorizadoPor.id).toBe(pessoa.gerente.id);

    const maior = await vender(
      comoGerente,
      pedido([{ variacaoId: a!, quantidade: 1 }], { descontoGeral: 5000 }),
    );
    expect(maior.status).toBe(400);
    expect(JSON.stringify(maior.body)).toMatch(/não pode passar do valor da venda/);
  });

  it('vendedor vai até 10%; acima disso, só com autorização do gerente', async () => {
    const [v] = await novoProduto(10);
    // 10% de 49,90 = 4,99: passa sem autorização.
    const ok = await vender(
      comoVendedor,
      pedido([{ variacaoId: v!, quantidade: 1 }], { descontoGeral: 499 }),
    );
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.descontoAutorizadoPor).toBeNull();

    const corpo = pedido([{ variacaoId: v!, quantidade: 1 }], { descontoGeral: 500 });
    const acima = await vender(comoVendedor, corpo);
    expect(acima.status).toBe(422);
    expect(acima.body.erro).toMatchObject({
      codigo: 'AUTORIZACAO_NECESSARIA',
      detalhes: { acoes: ['DESCONTO'] },
    });
    expect(acima.body.erro.mensagem).toMatch(/10,02% passa do seu limite de 10%/);

    // Gerente digita e-mail e senha no caixa do vendedor.
    const aut = await autorizar(comoVendedor, ['DESCONTO']);
    expect(aut.status, JSON.stringify(aut.body)).toBe(201);
    expect(aut.body.autorizador.id).toBe(pessoa.gerente.id);
    const liberada = await vender(comoVendedor, { ...corpo, autorizacaoId: aut.body.id });
    expect(liberada.status, JSON.stringify(liberada.body)).toBe(201);
    expect(liberada.body.descontoAutorizadoPor.id).toBe(pessoa.gerente.id);
    expect(liberada.body.vendedor.nome).toMatch(/VENDEDOR/);

    // Vale uma vez só.
    const denovo = await vender(comoVendedor, {
      ...pedido([{ variacaoId: v!, quantidade: 1 }], { descontoGeral: 500 }),
      autorizacaoId: aut.body.id,
    });
    expect(denovo.status).toBe(422);
    expect(denovo.body.erro).toMatchObject({ codigo: 'AUTORIZACAO_INVALIDA' });
    expect(denovo.body.erro.mensagem).toMatch(/já foi usada/);
  });

  it('a autorização exige senha certa, um gerente desta loja e vale só para quem pediu', async () => {
    const senhaErrada = await autorizar(
      comoVendedor,
      ['DESCONTO'],
      pessoa.gerente.email,
      'errada123',
    );
    expect(senhaErrada.status).toBe(422);
    expect(senhaErrada.body.erro).toMatchObject({
      codigo: 'AUTORIZACAO_NEGADA',
      mensagem: 'E-mail ou senha incorretos.',
    });
    const inexistente = await autorizar(comoVendedor, ['DESCONTO'], 'ninguem@teste.local');
    expect(inexistente.body.erro.mensagem).toBe('E-mail ou senha incorretos.');
    const outroVendedor = await autorizar(comoVendedor, ['DESCONTO'], emailVendedor2);
    expect(outroVendedor.status).toBe(422);
    expect(outroVendedor.body.erro.mensagem).toMatch(/não pode autorizar desconto acima do limite/);
    const deOutraLoja = await autorizar(comoVendedor, ['DESCONTO'], pessoa.gerenteSoL02.email);
    expect(deOutraLoja.body.erro.mensagem).toMatch(/não tem acesso a esta loja/);

    // Autorização pedida por um vendedor não serve para outro.
    const aut = await autorizar(comoVendedor, ['DESCONTO']);
    const [v] = await novoProduto(2);
    const alheia = await vender(comoVendedor2, {
      ...pedido([{ variacaoId: v!, quantidade: 1 }], { descontoGeral: 1000 }),
      autorizacaoId: aut.body.id,
    });
    expect(alheia.status).toBe(422);
    expect(alheia.body.erro.codigo).toBe('AUTORIZACAO_INVALIDA');

    // Autorização só para saldo negativo não libera desconto.
    const soNegativo = await autorizar(comoVendedor, ['ESTOQUE_NEGATIVO']);
    const naoCobre = await vender(comoVendedor, {
      ...pedido([{ variacaoId: v!, quantidade: 1 }], { descontoGeral: 1000 }),
      autorizacaoId: soNegativo.body.id,
    });
    expect(naoCobre.body.erro).toMatchObject({
      codigo: 'AUTORIZACAO_NECESSARIA',
      detalhes: { acoes: ['DESCONTO'] },
    });

    // Expirada (forçando a data no banco).
    await amb.banco.execute(
      sql`update autorizacoes set expira_em = now() - interval '1 minute' where id = ${aut.body.id}`,
    );
    const expirada = await vender(comoVendedor, {
      ...pedido([{ variacaoId: v!, quantidade: 1 }], { descontoGeral: 1000 }),
      autorizacaoId: aut.body.id,
    });
    expect(expirada.body.erro.mensagem).toMatch(/expirou/);

    const auditoria = await amb.banco.execute<{ acao: string }>(
      sql`select acao from auditoria where entidade = 'autorizacao' and empresa_id = ${empresa.empresaId}`,
    );
    const acoes = auditoria.rows.map((r) => r.acao);
    expect(acoes).toContain('AUTORIZAR');
    expect(acoes).toContain('AUTORIZACAO_NEGADA');
  });

  it('o limite vem da configuração da empresa', async () => {
    await comoAdmin
      .patch(`${API}/empresa`)
      .send({ configuracoes: { descontoMaximoVendedorPct: 5 } });
    const [v] = await novoProduto(2);
    const r = await vender(
      comoVendedor,
      pedido([{ variacaoId: v!, quantidade: 1 }], { descontoGeral: 499 }),
    );
    expect(r.body.erro?.codigo).toBe('AUTORIZACAO_NECESSARIA');
    await comoAdmin
      .patch(`${API}/empresa`)
      .send({ configuracoes: { descontoMaximoVendedorPct: 10 } });
  });
});

describe('pagamentos (V5)', () => {
  it('vários pagamentos, troco só em dinheiro, parcelas só no crédito', async () => {
    const [v] = await novoProduto(10);
    const base = pedido([{ variacaoId: v!, quantidade: 2 }]); // 99,80
    const misto = await vender(comoVendedor, {
      ...base,
      pagamentos: [
        { formaPagamentoId: forma.PIX, valor: 4980 },
        { formaPagamentoId: forma.DINHEIRO, valor: 5000, valorRecebido: 10_000 },
      ],
    });
    expect(misto.status, JSON.stringify(misto.body)).toBe(201);
    expect(misto.body.troco).toBe(5000);
    expect(misto.body.formasPagamento).toBe('Dinheiro + Pix');
    expect(misto.body.pagamentos[1]).toMatchObject({ valorRecebido: 10_000, troco: 5000 });

    const credito = await vender(comoVendedor, {
      ...pedido([{ variacaoId: v!, quantidade: 1 }]),
      pagamentos: [{ formaPagamentoId: forma.CREDITO, valor: 4990, parcelas: 3 }],
    });
    expect(credito.status).toBe(201);
    expect(credito.body.pagamentos[0].parcelas).toBe(3);

    const casos: [Record<string, unknown>[], RegExp][] = [
      [[{ formaPagamentoId: forma.PIX, valor: 4000 }], /Faltam R\$\s9,90/],
      [[{ formaPagamentoId: forma.PIX, valor: 5000 }], /passam do total/],
      [[{ formaPagamentoId: forma.PIX, valor: 4990, valorRecebido: 5000 }], /Troco só em dinheiro/],
      [[{ formaPagamentoId: forma.DEBITO, valor: 4990, parcelas: 2 }], /Parcelas só/],
      [[], /forma de pagamento/],
    ];
    const antes = await saldo(v!);
    for (const [pagamentos, mensagem] of casos) {
      const r = await vender(comoVendedor, {
        ...pedido([{ variacaoId: v!, quantidade: 1 }]),
        pagamentos,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(422);
      expect(r.body.erro.codigo).toBe('PAGAMENTO_INVALIDO');
      expect(r.body.erro.mensagem).toMatch(mensagem);
    }
    expect(await saldo(v!)).toBe(antes);

    const deOutra = await comoOutraEmpresa.get(`${API}/formas-pagamento`);
    const r = await vender(comoVendedor, {
      ...pedido([{ variacaoId: v!, quantidade: 1 }]),
      pagamentos: [{ formaPagamentoId: deOutra.body[0].id, valor: 4990 }],
    });
    expect(r.body.erro.codigo).toBe('FORMA_PAGAMENTO_INVALIDA');
  });
});

describe('idempotência (V2)', () => {
  it('o mesmo pedido enviado de novo devolve a venda já gravada', async () => {
    const [v] = await novoProduto(10);
    const corpo = pedido([{ variacaoId: v!, quantidade: 1 }]);
    const r1 = await vender(comoVendedor, corpo);
    const r2 = await vender(comoVendedor, corpo);
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r2.body.id).toBe(r1.body.id);
    expect(await saldo(v!)).toBe(9);
    // Outro usuário com a mesma chave: conflito, não devolve a venda de outro.
    const alheio = await vender(comoVendedor2, corpo);
    expect(alheio.status).toBe(409);
    expect(alheio.body.erro.codigo).toBe('CHAVE_REPETIDA');
  });

  it('cliques simultâneos com a mesma chave gravam uma venda só', async () => {
    const [v] = await novoProduto(10);
    const corpo = pedido([{ variacaoId: v!, quantidade: 2 }]);
    const respostas = await Promise.all(
      Array.from({ length: 6 }, () => vender(comoVendedor, corpo)),
    );
    for (const r of respostas) expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(new Set(respostas.map((r) => r.body.id)).size).toBe(1);
    expect(await saldo(v!)).toBe(8);
    const { rows } = await amb.banco.execute<{ n: number }>(
      sql`select count(*)::int as n from vendas where chave_idempotencia = ${corpo.chaveIdempotencia}`,
    );
    expect(rows[0]!.n).toBe(1);
  });

  it('a mesma venda com autorização do gerente, reenviada ao mesmo tempo, devolve a venda já gravada e usa a autorização uma vez', async () => {
    const [v] = await novoProduto(10);
    const aut = await autorizar(comoVendedor, ['DESCONTO']);
    expect(aut.status, JSON.stringify(aut.body)).toBe(201);
    // 20% de desconto: acima do limite do vendedor, só com a liberação.
    const corpo = {
      ...pedido([{ variacaoId: v!, quantidade: 1 }], { descontoGeral: 998 }),
      autorizacaoId: aut.body.id,
    };
    // A tela reenvia com a mesma chave quando a resposta não chega (proxy, conexão caiu).
    const respostas = await Promise.all(
      Array.from({ length: 4 }, () => vender(comoVendedor, corpo)),
    );

    for (const r of respostas) expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(new Set(respostas.map((r) => r.body.id)).size).toBe(1);
    const vendaId = respostas[0]!.body.id as string;
    expect(respostas[0]!.body.descontoAutorizadoPor.id).toBe(pessoa.gerente.id);
    const { rows } = await amb.banco.execute<{ n: number }>(
      sql`select count(*)::int as n from vendas where chave_idempotencia = ${corpo.chaveIdempotencia}`,
    );
    expect(rows[0]!.n).toBe(1);
    expect(await saldo(v!)).toBe(9);
    const usos = await amb.banco.execute<{ venda_id: string; usada: boolean }>(
      sql`select venda_id, usada_em is not null as usada from autorizacoes where id = ${aut.body.id}`,
    );
    expect(usos.rows).toEqual([{ venda_id: vendaId, usada: true }]);
    // Usada uma vez: outra venda com ela é recusada.
    const outra = await vender(comoVendedor, {
      ...pedido([{ variacaoId: v!, quantidade: 1 }], { descontoGeral: 998 }),
      autorizacaoId: aut.body.id,
    });
    expect(outra.status).toBe(422);
    expect(outra.body.erro.codigo).toBe('AUTORIZACAO_INVALIDA');
  });
});

describe('saldo insuficiente (E4)', () => {
  it('bloqueia; gerente libera no caixa do vendedor e fica registrado quem liberou', async () => {
    const [v] = await novoProduto(1);
    const antes = await contarVendas();
    const corpo = pedido([{ variacaoId: v!, quantidade: 3 }]);
    const r = await vender(comoVendedor, corpo);
    expect(r.status).toBe(422);
    expect(r.body.erro).toMatchObject({
      codigo: 'ESTOQUE_INSUFICIENTE',
      detalhes: { autorizavel: true, itens: [{ saldo: 1, quantidade: 3 }] },
    });
    const semAut = await vender(comoVendedor, { ...corpo, autorizarNegativo: true });
    expect(semAut.body.erro).toMatchObject({
      codigo: 'AUTORIZACAO_NECESSARIA',
      detalhes: { acoes: ['ESTOQUE_NEGATIVO'] },
    });
    expect(await contarVendas()).toBe(antes);

    const aut = await autorizar(comoVendedor, ['ESTOQUE_NEGATIVO']);
    const ok = await vender(comoVendedor, {
      ...corpo,
      autorizarNegativo: true,
      autorizacaoId: aut.body.id,
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.negativoAutorizadoPor.id).toBe(pessoa.gerente.id);
    expect(await saldo(v!)).toBe(-2);
    const extrato = await comoGerente.get(`${API}/estoque/variacoes/${v}/movimentacoes`);
    expect(extrato.body.itens[0]).toMatchObject({
      tipo: 'VENDA',
      autorizadoPor: { id: pessoa.gerente.id },
    });
    expect(extrato.body.itens[0].usuario.id).not.toBe(pessoa.gerente.id);
  });

  it('com a liberação desligada na empresa, ninguém deixa o saldo negativo', async () => {
    await comoAdmin
      .patch(`${API}/empresa`)
      .send({ configuracoes: { permiteAutorizarEstoqueNegativo: false } });
    const [v] = await novoProduto(1);
    const r = await vender(comoGerente, {
      ...pedido([{ variacaoId: v!, quantidade: 2 }]),
      autorizarNegativo: true,
    });
    expect(r.status).toBe(422);
    expect(r.body.erro).toMatchObject({
      codigo: 'ESTOQUE_INSUFICIENTE',
      detalhes: { autorizavel: false },
    });
    expect(r.body.erro.mensagem).toMatch(/não permite saldo negativo/);
    // Vale também para as saídas da Fase 3.
    const s = await comoGerente.post(`${API}/saidas`).send({
      motivo: 'AVARIA',
      autorizarNegativo: true,
      itens: [{ variacaoId: v!, quantidade: 2 }],
    });
    expect(s.body.erro?.codigo).toBe('ESTOQUE_INSUFICIENTE');
    expect((await comoVendedor.get(`${API}/vendas/parametros`)).body.permiteAutorizarNegativo).toBe(
      false,
    );
    await comoAdmin
      .patch(`${API}/empresa`)
      .send({ configuracoes: { permiteAutorizarEstoqueNegativo: true } });
  });
});

describe('cancelamento (V6)', () => {
  it('devolve ao estoque, registra quem e por quê, e só uma vez', async () => {
    const [v] = await novoProduto(10);
    const venda = await vender(comoVendedor, pedido([{ variacaoId: v!, quantidade: 4 }]));
    expect(await saldo(v!)).toBe(6);

    const negado = await comoVendedor
      .post(`${API}/vendas/${venda.body.id}/cancelar`)
      .send({ motivo: 'Cliente desistiu' });
    expect(negado.status).toBe(422);
    expect(negado.body.erro).toMatchObject({
      codigo: 'AUTORIZACAO_NECESSARIA',
      detalhes: { acoes: ['CANCELAR_VENDA'] },
    });

    const r = await comoGerente
      .post(`${API}/vendas/${venda.body.id}/cancelar`)
      .send({ motivo: 'Cliente desistiu' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({
      status: 'CANCELADA',
      cancelamento: {
        por: { id: pessoa.gerente.id },
        motivo: 'Cliente desistiu',
        autorizadoPor: null,
      },
    });
    expect(await saldo(v!)).toBe(10);
    const extrato = await comoGerente.get(`${API}/estoque/variacoes/${v}/movimentacoes`);
    expect(extrato.body.itens[0]).toMatchObject({
      tipo: 'ESTORNO',
      quantidade: 4,
      custoUnitario: 1500,
      origem: { descricao: `Cancelamento: Venda ${venda.body.numero}` },
    });
    expect(extrato.body.itens[1].estornada).toBe(true);

    const denovo = await comoGerente
      .post(`${API}/vendas/${venda.body.id}/cancelar`)
      .send({ motivo: 'De novo' });
    expect(denovo.status).toBe(409);
    expect(denovo.body.erro.codigo).toBe('JA_CANCELADA');
  });

  it('dois cancelamentos da mesma venda ao mesmo tempo: um vence e o estorno não se repete (L7)', async () => {
    const [v] = await novoProduto(10);
    const vendas = await Promise.all(
      Array.from({ length: 3 }, () =>
        vender(comoVendedor, pedido([{ variacaoId: v!, quantidade: 2 }])),
      ),
    );
    for (const r of vendas) expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await saldo(v!)).toBe(4);
    const ids = vendas.map((r) => r.body.id as string);

    // Gerente e administrador cancelam cada venda no mesmo instante.
    const respostas = await Promise.all(
      ids.flatMap((vendaId) =>
        [comoGerente, comoAdmin].map((a) =>
          a.post(`${API}/vendas/${vendaId}/cancelar`).send({ motivo: 'Cancelamento duplo' }),
        ),
      ),
    );
    ids.forEach((vendaId, k) => {
      const par = respostas.slice(2 * k, 2 * k + 2);
      const resumo = `venda ${vendaId}: ${par.map((r) => `${r.status} ${JSON.stringify(r.body.erro ?? r.body.status)}`).join(' | ')}`;
      expect(par.map((r) => r.status).sort(), resumo).toEqual([200, 409]);
      expect(par.find((r) => r.status === 409)!.body.erro.codigo, resumo).toBe('JA_CANCELADA');
    });

    // Cada baixa tem exatamente um estorno; o saldo voltou uma vez só.
    const { rows } = await amb.banco.execute<{ baixas: number; estornos: number }>(sql`
      select count(*) filter (where tipo = 'VENDA')::int as baixas,
             count(*) filter (where tipo = 'ESTORNO')::int as estornos
        from movimentacoes where origem_tipo = 'VENDA' and origem_id in ${ids}`);
    expect(rows[0]).toEqual({ baixas: 3, estornos: 3 });
    expect(await saldo(v!)).toBe(10);
    expect((await comoGerente.get(`${API}/estoque/conferencia`)).body.divergencias).toEqual([]);
  });

  it('vendedor cancela com a autorização do gerente', async () => {
    const [v] = await novoProduto(5);
    const venda = await vender(comoVendedor, pedido([{ variacaoId: v!, quantidade: 1 }]));
    const aut = await autorizar(comoVendedor, ['CANCELAR_VENDA']);
    const r = await comoVendedor
      .post(`${API}/vendas/${venda.body.id}/cancelar`)
      .send({ motivo: 'Cobrado errado', autorizacaoId: aut.body.id });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.cancelamento.por.id).not.toBe(pessoa.gerente.id);
    expect(r.body.cancelamento.autorizadoPor.id).toBe(pessoa.gerente.id);
    expect(await saldo(v!)).toBe(5);
  });

  it('o banco não deixa alterar venda, itens nem pagamentos', async () => {
    const [v] = await novoProduto(5);
    const venda = await vender(comoVendedor, pedido([{ variacaoId: v!, quantidade: 1 }]));
    const tentativas = [
      sql`update vendas set total = 1, subtotal = 1 where id = ${venda.body.id}`,
      sql`delete from vendas where id = ${venda.body.id}`,
      sql`update vendas_itens set preco_unitario = 1 where venda_id = ${venda.body.id}`,
      sql`delete from vendas_pagamentos where venda_id = ${venda.body.id}`,
    ];
    for (const t of tentativas) {
      await expect(amb.banco.execute(t)).rejects.toThrow();
    }
    await comoGerente.post(`${API}/vendas/${venda.body.id}/cancelar`).send({ motivo: 'Teste' });
    // Cancelada não volta a ser finalizada.
    await expect(
      amb.banco.execute(
        sql`update vendas set status = 'FINALIZADA', cancelado_por = null, cancelado_em = null,
            motivo_cancelamento = null where id = ${venda.body.id}`,
      ),
    ).rejects.toThrow();
  });
});

describe('histórico e fechamento do dia', () => {
  it('filtra e resume por forma de pagamento só as vendas finalizadas', async () => {
    // Loja L02 isolada: só as vendas deste teste.
    const [v] = await novoProduto(0);
    await comoGerenteL02
      .post(`${API}/entradas`)
      .send({ itens: [{ variacaoId: v!, quantidade: 20, custoUnitario: 1000 }] });
    const pix = await vender(comoGerenteL02, pedido([{ variacaoId: v!, quantidade: 1 }]));
    const dinheiro = await vender(comoGerenteL02, {
      ...pedido([{ variacaoId: v!, quantidade: 2 }]),
      pagamentos: [{ formaPagamentoId: forma.DINHEIRO, valor: 9980, valorRecebido: 10_000 }],
    });
    const cancelada = await vender(comoGerenteL02, pedido([{ variacaoId: v!, quantidade: 1 }]));
    await comoGerenteL02
      .post(`${API}/vendas/${cancelada.body.id}/cancelar`)
      .send({ motivo: 'Teste' });
    for (const r of [pix, dinheiro, cancelada]) expect(r.status).toBe(201);

    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(
      new Date(),
    );
    const lista = await comoGerenteL02
      .get(`${API}/vendas`)
      .query({ de: hoje, ate: hoje, variacaoId: v });
    expect(lista.status, JSON.stringify(lista.body)).toBe(200);
    expect(lista.body.total).toBe(3);
    expect(lista.body.resumo).toMatchObject({ quantidade: 2, total: 14_970, troco: 20 });
    const porForma = Object.fromEntries(
      lista.body.resumo.porForma.map((f: { formaPagamento: { nome: string }; total: number }) => [
        f.formaPagamento.nome,
        f.total,
      ]),
    );
    expect(porForma).toEqual({ Dinheiro: 9980, Pix: 4990 });

    const soDinheiro = await comoGerenteL02
      .get(`${API}/vendas`)
      .query({ formaPagamentoId: forma.DINHEIRO, variacaoId: v });
    expect(soDinheiro.body.itens.map((i: { id: string }) => i.id)).toEqual([dinheiro.body.id]);
    const canceladas = await comoGerenteL02
      .get(`${API}/vendas`)
      .query({ status: 'CANCELADA', variacaoId: v });
    expect(canceladas.body.total).toBe(1);
    expect(canceladas.body.resumo.quantidade).toBe(0);
    const ontem = await comoGerenteL02
      .get(`${API}/vendas`)
      .query({ ate: '2020-01-01', variacaoId: v });
    expect(ontem.body.total).toBe(0);
    const porNumero = await comoGerenteL02.get(`${API}/vendas`).query({ numero: pix.body.numero });
    expect(porNumero.body.itens[0].id).toBe(pix.body.id);
    const doVendedor = await comoVendedor
      .get(`${API}/vendas`)
      .query({ vendedorId: pessoa.gerente.id, variacaoId: v });
    expect(doVendedor.status).toBe(200);
    expect(doVendedor.body.total).toBe(0); // vendedor está na L01
  });
});

describe('nenhuma venda deixa estoque pela metade (V1)', () => {
  it('falta de um item recusa a venda inteira', async () => {
    const [a, b, c] = await novoProduto(3, [id.preto, id.branco, id.azul]);
    await comoGerente.post(`${API}/saidas`).send({
      motivo: 'PERDA',
      itens: [{ variacaoId: c!, quantidade: 3 }],
    });
    const antes = await contarVendas();
    const r = await vender(
      comoVendedor,
      pedido([
        { variacaoId: a!, quantidade: 1 },
        { variacaoId: b!, quantidade: 2 },
        { variacaoId: c!, quantidade: 1 },
      ]),
    );
    expect(r.status).toBe(422);
    expect(await contarVendas()).toBe(antes);
    expect([await saldo(a!), await saldo(b!), await saldo(c!)]).toEqual([3, 3, 0]);
  });

  it('falha depois da baixa do estoque desfaz tudo', async () => {
    const [a, b] = await novoProduto(5, [id.preto, id.branco]);
    const servico = amb.app.get(VendasService);
    // Simula uma queda no último passo, depois de itens, pagamentos e baixas gravados.
    const espiao = vi
      .spyOn(servico, 'obter')
      .mockRejectedValueOnce(new Error('falha simulada no fim da venda'));
    const antes = await contarVendas();
    const r = await vender(
      comoVendedor,
      pedido([
        { variacaoId: a!, quantidade: 2 },
        { variacaoId: b!, quantidade: 1 },
      ]),
    );
    espiao.mockRestore();
    expect(r.status).toBe(500);
    expect(await contarVendas()).toBe(antes);
    expect([await saldo(a!), await saldo(b!)]).toEqual([5, 5]);
    const { rows } = await amb.banco.execute<{ n: number }>(sql`
      select count(*)::int as n from movimentacoes m
       where m.origem_tipo = 'VENDA' and not exists (select 1 from vendas v where v.id = m.origem_id)`);
    expect(rows[0]!.n).toBe(0);
  });

  it('vendas simultâneas disputando o mesmo estoque: cada uma entra inteira ou não entra', async () => {
    const ids = await novoProduto(8, [id.preto, id.branco, id.azul]);
    const caixas = [comoVendedor, comoVendedor2, comoGerente];
    let semente = 7;
    const sorteio = (n: number) =>
      (semente = (semente * 1_103_515_245 + 12_345) % 2_147_483_648) % n;
    const planos = Array.from({ length: 30 }, () =>
      [...ids]
        .sort(() => sorteio(3) - 1)
        .slice(0, 1 + sorteio(3))
        .map((variacaoId) => ({ variacaoId, quantidade: 1 + sorteio(2) })),
    );
    const respostas = await Promise.all(
      planos.map((itens, i) => vender(caixas[i % caixas.length]!, pedido(itens))),
    );

    const esperado = new Map(ids.map((x) => [x, 8]));
    const aceitas: string[] = [];
    respostas.forEach((r, i) => {
      if (r.status === 201) {
        aceitas.push(r.body.id);
        for (const it of planos[i]!)
          esperado.set(it.variacaoId, esperado.get(it.variacaoId)! - it.quantidade);
      } else {
        expect(r.status, JSON.stringify(r.body)).toBe(422);
        expect(r.body.erro.codigo).toBe('ESTOQUE_INSUFICIENTE');
      }
    });
    expect(aceitas.length).toBeGreaterThan(3);
    expect(aceitas.length).toBeLessThan(30);
    for (const x of ids) {
      expect(await saldo(x)).toBe(esperado.get(x));
      expect(await saldo(x)).toBeGreaterThanOrEqual(0);
    }
    // Cada venda aceita tem todos os itens baixados; nenhuma baixa sem venda.
    const { rows } = await amb.banco.execute<{ venda: string; itens: number; baixas: number }>(sql`
      select v.id as venda,
             (select count(*)::int from vendas_itens i where i.venda_id = v.id) as itens,
             (select count(*)::int from movimentacoes m
               where m.origem_tipo = 'VENDA' and m.origem_id = v.id and m.tipo = 'VENDA') as baixas
        from vendas v where v.id in ${aceitas}`);
    expect(rows).toHaveLength(aceitas.length);
    for (const l of rows) expect(l.baixas).toBe(l.itens);
    expect((await comoGerente.get(`${API}/estoque/conferencia`)).body.divergencias).toEqual([]);
  });

  it('vendas, cancelamentos e entradas ao mesmo tempo mantêm saldo = soma das movimentações', async () => {
    const ids = await novoProduto(20, [id.preto, id.branco]);
    const vendidas = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        vender(comoVendedor, pedido([{ variacaoId: ids[i % 2]!, quantidade: 2 }])),
      ),
    );
    const operacoes = [
      ...Array.from({ length: 12 }, (_, i) =>
        vender(
          i % 2 ? comoVendedor2 : comoGerente,
          pedido(ids.map((variacaoId) => ({ variacaoId, quantidade: 1 }))),
        ),
      ),
      ...vendidas.map((v) =>
        comoGerente.post(`${API}/vendas/${v.body.id}/cancelar`).send({ motivo: 'Concorrência' }),
      ),
      ...Array.from({ length: 4 }, () =>
        comoGerente.post(`${API}/entradas`).send({
          itens: ids.map((variacaoId) => ({ variacaoId, quantidade: 1, custoUnitario: 1400 })),
        }),
      ),
    ];
    const respostas = await Promise.all(operacoes);
    for (const r of respostas) {
      expect([200, 201, 422], JSON.stringify(r.body)).toContain(r.status);
      if (r.status === 422) expect(r.body.erro.codigo).toBe('ESTOQUE_INSUFICIENTE');
    }
    expect((await comoGerente.get(`${API}/estoque/conferencia`)).body.divergencias).toEqual([]);
  });
});
