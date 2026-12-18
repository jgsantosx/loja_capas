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
  SENHA_PADRAO,
} from './ambiente.js';

let amb: Ambiente;
let empresa: EmpresaTeste;
/** Gerente das duas lojas, operando na L01. */
let comoGerente: Agente;
let comoGerenteL02: Agente;
let comoVendedor: Agente;
let comoOutraEmpresa: Agente;
let emailGerente = '';
let idGerente = '';

const id = { capinhas: '', preto: '', iphone13: '' };
const forma = {} as Record<'DINHEIRO' | 'PIX' | 'DEBITO' | 'CREDITO', string>;
let contador = 0;

/** Hoje no fuso da empresa (padrão America/Sao_Paulo). */
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/** Produto com uma variação, com estoque inicial (custo 15,00) na L01. */
async function novoItem(preco = 4990, estoque = 10): Promise<string> {
  const r = await comoGerente.post(`${API}/produtos`).send({
    nome: `Capinha Devolve ${++contador}`,
    categoriaId: id.capinhas,
    precoVenda: preco,
    variacoes: [{ corId: id.preto, compatibilidades: [{ modeloAparelhoId: id.iphone13 }] }],
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const variacaoId = r.body.variacoes[0].id as string;
  if (estoque > 0) {
    const e = await comoGerente
      .post(`${API}/entradas`)
      .send({ itens: [{ variacaoId, quantidade: estoque, custoUnitario: 1500 }] });
    expect(e.status, JSON.stringify(e.body)).toBe(201);
  }
  return variacaoId;
}

interface Venda {
  id: string;
  numero: number;
  status: string;
  total: number;
  formasPagamento: string;
  itens: { id: string; quantidade: number; total: number; quantidadeDevolvida: number }[];
  vales: { numero: number; valor: number }[];
  devolucoes: { numero: number; status: string }[];
}

/** Vende e paga no Pix o que o vale não cobrir. */
async function vender(
  agente: Agente,
  itens: { variacaoId: string; quantidade: number; precoUnitario: number }[],
  extra: { descontoGeral?: number; vales?: { devolucaoId: string; valor: number }[] } = {},
): Promise<Venda> {
  const r = await venderBruto(agente, itens, extra);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as Venda;
}

function venderBruto(
  agente: Agente,
  itens: { variacaoId: string; quantidade: number; precoUnitario: number }[],
  extra: { descontoGeral?: number; vales?: { devolucaoId: string; valor: number }[] } = {},
) {
  const total =
    itens.reduce((a, i) => a + i.quantidade * i.precoUnitario, 0) - (extra.descontoGeral ?? 0);
  const vales = (extra.vales ?? []).reduce((a, v) => a + v.valor, 0);
  return agente.post(`${API}/vendas`).send({
    chaveIdempotencia: randomUUID(),
    itens,
    descontoGeral: extra.descontoGeral ?? 0,
    vales: extra.vales ?? [],
    pagamentos: total > vales ? [{ formaPagamentoId: forma.PIX, valor: total - vales }] : [],
  });
}

interface ItemPedido {
  vendaItemId: string;
  quantidade: number;
  destino?: 'ESTOQUE' | 'DEFEITO';
}

function devolver(
  agente: Agente,
  vendaId: string,
  itens: ItemPedido[],
  extra: Record<string, unknown> = {},
) {
  return agente.post(`${API}/devolucoes`).send({
    chaveIdempotencia: randomUUID(),
    vendaId,
    itens: itens.map((i) => ({ destino: 'ESTOQUE', ...i })),
    motivo: 'Não serviu no aparelho',
    restituicao: 'VALE',
    ...extra,
  });
}

interface Devolucao {
  id: string;
  numero: number;
  status: string;
  valorTotal: number;
  valorVale: number;
  saldoVale: number;
  valorReembolso: number;
  formaReembolso: { id: string } | null;
  reembolsoAutorizadoPor: { id: string } | null;
  custoTotal: number | null;
  itens: { quantidade: number; valor: number; destino: string; custoUnitario: number | null }[];
  usosVale: { venda: { id: string; numero: number; status: string }; valor: number }[];
}

async function devolverOk(
  agente: Agente,
  vendaId: string,
  itens: ItemPedido[],
  extra: Record<string, unknown> = {},
): Promise<Devolucao> {
  const r = await devolver(agente, vendaId, itens, extra);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as Devolucao;
}

async function saldo(variacaoId: string): Promise<number> {
  const r = await comoGerente.get(`${API}/estoque/variacoes/${variacaoId}`);
  return r.body.lojas.find((l: { loja: { codigo: string } }) => l.loja.codigo === 'L01').quantidade;
}

async function vale(numero: number) {
  return comoVendedor.get(`${API}/devolucoes/vale`).query({ numero });
}

async function venda(vendaId: string): Promise<Venda> {
  return (await comoGerente.get(`${API}/vendas/${vendaId}`)).body as Venda;
}

beforeAll(async () => {
  amb = await criarAmbiente();
  empresa = await criarEmpresa(amb.banco, { lojas: ['L01', 'L02'] });
  const gerente = await criarUsuario(amb.banco, {
    empresaId: empresa.empresaId,
    papel: 'GERENTE',
    lojaIds: empresa.lojaIds,
  });
  emailGerente = gerente.email;
  idGerente = gerente.id;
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
    forma[f.tipo as keyof typeof forma] = f.id;
  }
});
afterAll(() => amb.fechar());

describe('troca com vale', () => {
  it('devolve um item em vale, paga a troca com ele e desfaz tudo na ordem certa', async () => {
    const capa = await novoItem(4990);
    const outra = await novoItem(5990);
    // 3 × 49,90 com 0,10 de desconto: o item custou 149,60.
    const v1 = await vender(
      comoVendedor,
      [{ variacaoId: capa, quantidade: 3, precoUnitario: 4990 }],
      {
        descontoGeral: 10,
      },
    );
    expect(await saldo(capa)).toBe(7);

    // O vendedor faz sozinho a devolução em vale; a unidade volta ao estoque pelo custo dela.
    const d1 = await devolverOk(comoVendedor, v1.id, [
      { vendaItemId: v1.itens[0]!.id, quantidade: 1 },
    ]);
    expect(d1).toMatchObject({
      numero: 1,
      status: 'CONFIRMADA',
      valorTotal: 4987, // 149,60 ÷ 3, arredondado
      valorVale: 4987,
      saldoVale: 4987,
      valorReembolso: 0,
      formaReembolso: null,
      custoTotal: null, // vendedor não vê custo
    });
    expect(await saldo(capa)).toBe(8);
    const extrato = await comoGerente.get(`${API}/estoque/variacoes/${capa}/movimentacoes`);
    expect(extrato.body.itens[0]).toMatchObject({
      tipo: 'DEVOLUCAO',
      quantidade: 1,
      custoUnitario: 1500,
      origem: { tipo: 'DEVOLUCAO', numero: 1, descricao: 'Devolução de cliente 1' },
    });
    const detalhe = await venda(v1.id);
    expect(detalhe.itens[0]).toMatchObject({ quantidadeDevolvida: 1, valorDevolvido: 4987 });
    expect(detalhe.devolucoes).toMatchObject([{ numero: 1, status: 'CONFIRMADA' }]);

    // No caixa, o vale aparece pelo número.
    const consulta = await vale(1);
    expect(consulta.status, JSON.stringify(consulta.body)).toBe(200);
    expect(consulta.body).toMatchObject({ devolucaoId: d1.id, valor: 4987, saldo: 4987 });

    // Troca por um item de 59,90: o vale paga 49,87 e o cliente completa no Pix.
    const v2 = await vender(
      comoVendedor,
      [{ variacaoId: outra, quantidade: 1, precoUnitario: 5990 }],
      {
        vales: [{ devolucaoId: d1.id, valor: 4987 }],
      },
    );
    expect(v2.formasPagamento).toBe('Pix + Vale-troca');
    expect(v2.vales).toEqual([{ devolucaoId: d1.id, numero: 1, valor: 4987 }]);
    expect((await vale(1)).body.saldo).toBe(0);
    const usado = await comoGerente.get(`${API}/devolucoes/${d1.id}`);
    expect(usado.body).toMatchObject({
      saldoVale: 0,
      usosVale: [{ venda: { numero: v2.numero, status: 'FINALIZADA' }, valor: 4987 }],
      custoTotal: 1500,
    });

    // O vale não paga duas vezes.
    const denovo = await venderBruto(
      comoVendedor,
      [{ variacaoId: outra, quantidade: 1, precoUnitario: 5990 }],
      {
        vales: [{ devolucaoId: d1.id, valor: 100 }],
      },
    );
    expect(denovo.status).toBe(422);
    expect(denovo.body.erro.codigo).toBe('VALE_SEM_SALDO');

    // Devolução com vale usado não é cancelada; a venda da troca, sim — e o saldo volta.
    const bloqueada = await comoGerente
      .post(`${API}/devolucoes/${d1.id}/cancelar`)
      .send({ motivo: 'Registrada errado' });
    expect(bloqueada.status).toBe(422);
    expect(bloqueada.body.erro.codigo).toBe('VALE_USADO');
    expect(bloqueada.body.erro.mensagem).toContain(`venda ${v2.numero}`);
    const semDev = await comoGerente
      .post(`${API}/vendas/${v1.id}/cancelar`)
      .send({ motivo: 'Cliente desistiu' });
    expect(semDev.status).toBe(422);
    expect(semDev.body.erro.codigo).toBe('VENDA_COM_DEVOLUCAO');
    const c2 = await comoGerente
      .post(`${API}/vendas/${v2.id}/cancelar`)
      .send({ motivo: 'Errou a troca' });
    expect(c2.status, JSON.stringify(c2.body)).toBe(200);
    expect((await vale(1)).body.saldo).toBe(4987);

    // Agora a devolução pode ser cancelada: a unidade sai de novo e o vale deixa de valer.
    const vendedorNao = await comoVendedor
      .post(`${API}/devolucoes/${d1.id}/cancelar`)
      .send({ motivo: 'Registrada errado' });
    expect(vendedorNao.status).toBe(403);
    const cancelada = await comoGerente
      .post(`${API}/devolucoes/${d1.id}/cancelar`)
      .send({ motivo: 'Registrada errado' });
    expect(cancelada.status, JSON.stringify(cancelada.body)).toBe(200);
    expect(cancelada.body).toMatchObject({ status: 'CANCELADA', saldoVale: 0 });
    expect(await saldo(capa)).toBe(7);
    const invalido = await vale(1);
    expect(invalido.status).toBe(422);
    expect(invalido.body.erro.codigo).toBe('VALE_INVALIDO');
    const duasVezes = await comoGerente
      .post(`${API}/devolucoes/${d1.id}/cancelar`)
      .send({ motivo: 'De novo' });
    expect(duasVezes.status).toBe(409);
    // Sem devolução valendo, a venda original pode ser cancelada.
    const c1 = await comoGerente
      .post(`${API}/vendas/${v1.id}/cancelar`)
      .send({ motivo: 'Desistiu' });
    expect(c1.status, JSON.stringify(c1.body)).toBe(200);
    expect(await saldo(capa)).toBe(10);
    const devolverCancelada = await devolver(comoVendedor, v1.id, [
      { vendaItemId: v1.itens[0]!.id, quantidade: 1 },
    ]);
    expect(devolverCancelada.status).toBe(422);
    expect(devolverCancelada.body.erro.codigo).toBe('VENDA_CANCELADA');

    // Conferência do estoque continua batendo.
    const conferencia = await comoGerente.get(`${API}/estoque/conferencia`);
    expect(conferencia.body.divergencias).toEqual([]);
  });

  it('o vale não dá troco e o resto fica nele para a próxima compra', async () => {
    const capa = await novoItem(4990);
    const barata = await novoItem(1990);
    const v = await vender(comoGerente, [{ variacaoId: capa, quantidade: 1, precoUnitario: 4990 }]);
    const d = await devolverOk(comoGerente, v.id, [{ vendaItemId: v.itens[0]!.id, quantidade: 1 }]);
    const demais = await venderBruto(
      comoGerente,
      [{ variacaoId: barata, quantidade: 1, precoUnitario: 1990 }],
      {
        vales: [{ devolucaoId: d.id, valor: 4990 }],
      },
    );
    expect(demais.status).toBe(400);
    expect(JSON.stringify(demais.body)).toContain('não dá troco');
    const t = await vender(
      comoGerente,
      [{ variacaoId: barata, quantidade: 1, precoUnitario: 1990 }],
      {
        vales: [{ devolucaoId: d.id, valor: 1990 }],
      },
    );
    expect(t.formasPagamento).toBe('Vale-troca');
    expect((await vale(d.numero)).body.saldo).toBe(3000);
    // Vale de outra loja não vale aqui.
    const l02 = await comoGerenteL02.get(`${API}/devolucoes/vale`).query({ numero: d.numero });
    expect(l02.status).toBe(404);
    // Lista de vales com saldo.
    const lista = await comoVendedor.get(`${API}/devolucoes`).query({ comSaldo: 'true' });
    expect(lista.body.itens.map((x: { id: string }) => x.id)).toContain(d.id);
  });

  it('dois caixas não gastam o mesmo saldo do vale', async () => {
    const capa = await novoItem(4990);
    const v = await vender(comoGerente, [{ variacaoId: capa, quantidade: 1, precoUnitario: 4990 }]);
    const d = await devolverOk(comoGerente, v.id, [{ vendaItemId: v.itens[0]!.id, quantidade: 1 }]);
    const respostas = await Promise.all(
      [comoGerente, comoVendedor].map((a) =>
        venderBruto(a, [{ variacaoId: capa, quantidade: 1, precoUnitario: 4990 }], {
          vales: [{ devolucaoId: d.id, valor: 4990 }],
        }),
      ),
    );
    expect(respostas.map((r) => r.status).sort()).toEqual([201, 422]);
    expect((await vale(d.numero)).body.saldo).toBe(0);
  });

  it('a mesma venda com vale, reenviada ao mesmo tempo, devolve a venda já gravada (V2)', async () => {
    const capa = await novoItem(4990);
    const v = await vender(comoGerente, [{ variacaoId: capa, quantidade: 1, precoUnitario: 4990 }]);
    const d = await devolverOk(comoGerente, v.id, [{ vendaItemId: v.itens[0]!.id, quantidade: 1 }]);
    const estoqueAntes = await saldo(capa);
    // A tela reenvia com a mesma chave quando a resposta não chega (proxy, conexão caiu).
    const corpo = {
      chaveIdempotencia: randomUUID(),
      itens: [{ variacaoId: capa, quantidade: 1, precoUnitario: 4990 }],
      descontoGeral: 0,
      vales: [{ devolucaoId: d.id, valor: 4990 }],
      pagamentos: [],
    };
    const respostas = await Promise.all(
      Array.from({ length: 4 }, () => comoVendedor.post(`${API}/vendas`).send(corpo)),
    );

    for (const r of respostas) expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(new Set(respostas.map((r) => r.body.id)).size).toBe(1);
    const { rows } = await amb.banco.execute<{ n: number }>(
      sql`select count(*)::int as n from vendas where chave_idempotencia = ${corpo.chaveIdempotencia}`,
    );
    expect(rows[0]!.n).toBe(1);
    expect(await saldo(capa)).toBe(estoqueAntes - 1);
    const usado = await comoGerente.get(`${API}/devolucoes/${d.id}`);
    expect(usado.body.saldoVale).toBe(0);
    expect(usado.body.usosVale).toEqual([
      expect.objectContaining({ venda: expect.objectContaining({ status: 'FINALIZADA' }) }),
    ]);
    expect(usado.body.usosVale[0].valor).toBe(4990);
  });
});

describe('quantidades e valores', () => {
  it('devolve aos poucos até o total do item, nunca mais', async () => {
    const capa = await novoItem(1000);
    // 3 × 10,00 com 0,01 de desconto: 29,99 no item.
    const v = await vender(
      comoGerente,
      [{ variacaoId: capa, quantidade: 3, precoUnitario: 1000 }],
      {
        descontoGeral: 1,
      },
    );
    const item = v.itens[0]!.id;
    const a = await devolverOk(comoGerente, v.id, [{ vendaItemId: item, quantidade: 1 }]);
    const b = await devolverOk(comoGerente, v.id, [{ vendaItemId: item, quantidade: 1 }]);
    const demais = await devolver(comoGerente, v.id, [{ vendaItemId: item, quantidade: 2 }]);
    expect(demais.status).toBe(422);
    expect(demais.body.erro).toMatchObject({ codigo: 'QUANTIDADE_DEVOLVIDA' });
    expect(demais.body.erro.mensagem).toContain('resta 1');
    const c = await devolverOk(comoGerente, v.id, [{ vendaItemId: item, quantidade: 1 }]);
    expect([a.valorTotal, b.valorTotal, c.valorTotal]).toEqual([1000, 999, 1000]); // 29,99 em três: arredonda sobre o acumulado
    const nada = await devolver(comoGerente, v.id, [{ vendaItemId: item, quantidade: 1 }]);
    expect(nada.body.erro.mensagem).toContain('já foi devolvido');

    // Cancelando uma do meio e devolvendo de novo, o total continua o do item.
    const cancelada = await comoGerente
      .post(`${API}/devolucoes/${b.id}/cancelar`)
      .send({ motivo: 'Errado' });
    expect(cancelada.status).toBe(200);
    const d = await devolverOk(comoGerente, v.id, [{ vendaItemId: item, quantidade: 1 }]);
    expect(a.valorTotal + c.valorTotal + d.valorTotal).toBe(2999);
  });

  it('recusa item de outra venda, repetido e pedido repetido', async () => {
    const capa = await novoItem(4990);
    const v1 = await vender(comoGerente, [
      { variacaoId: capa, quantidade: 1, precoUnitario: 4990 },
    ]);
    const v2 = await vender(comoGerente, [
      { variacaoId: capa, quantidade: 1, precoUnitario: 4990 },
    ]);
    const outraVenda = await devolver(comoGerente, v1.id, [
      { vendaItemId: v2.itens[0]!.id, quantidade: 1 },
    ]);
    expect(outraVenda.status).toBe(422);
    expect(outraVenda.body.erro.codigo).toBe('ITEM_INVALIDO');
    const repetido = await devolver(comoGerente, v1.id, [
      { vendaItemId: v1.itens[0]!.id, quantidade: 1 },
      { vendaItemId: v1.itens[0]!.id, quantidade: 1 },
    ]);
    expect(repetido.status).toBe(400);
    const semMotivo = await devolver(
      comoGerente,
      v1.id,
      [{ vendaItemId: v1.itens[0]!.id, quantidade: 1 }],
      {
        motivo: '',
      },
    );
    expect(semMotivo.status).toBe(400);

    // Mesmo pedido duas vezes (clique duplo): uma devolução só.
    const corpo = {
      chaveIdempotencia: randomUUID(),
      vendaId: v1.id,
      itens: [{ vendaItemId: v1.itens[0]!.id, quantidade: 1, destino: 'ESTOQUE' }],
      motivo: 'Cor errada',
      restituicao: 'VALE',
    };
    const [r1, r2] = await Promise.all([
      comoGerente.post(`${API}/devolucoes`).send(corpo),
      comoGerente.post(`${API}/devolucoes`).send(corpo),
    ]);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    expect(r1.body.id).toBe(r2.body.id);
    expect((await venda(v1.id)).devolucoes).toHaveLength(1);

    // Outra loja e outra empresa não enxergam a venda.
    const l02 = await devolver(comoGerenteL02, v2.id, [
      { vendaItemId: v2.itens[0]!.id, quantidade: 1 },
    ]);
    expect(l02.status).toBe(404);
    const outra = await devolver(comoOutraEmpresa, v2.id, [
      { vendaItemId: v2.itens[0]!.id, quantidade: 1 },
    ]);
    expect([404, 422]).toContain(outra.status);
  });

  it('duas devoluções da última unidade ao mesmo tempo: só uma passa', async () => {
    const capa = await novoItem(4990);
    const v = await vender(comoGerente, [{ variacaoId: capa, quantidade: 1, precoUnitario: 4990 }]);
    const respostas = await Promise.all(
      [comoGerente, comoVendedor].map((a) =>
        devolver(a, v.id, [{ vendaItemId: v.itens[0]!.id, quantidade: 1 }]),
      ),
    );
    expect(respostas.map((r) => r.status).sort()).toEqual([201, 422]);
    expect(await saldo(capa)).toBe(10);
  });
});

describe('defeito e reembolso', () => {
  it('item com defeito não volta ao estoque; dinheiro só com gerente', async () => {
    const capa = await novoItem(4990);
    const v = await vender(comoVendedor, [
      { variacaoId: capa, quantidade: 2, precoUnitario: 4990 },
    ]);
    const item = v.itens[0]!.id;
    const pedido = {
      restituicao: 'REEMBOLSO',
      formaReembolsoId: forma.DINHEIRO,
    };

    // Vendedor precisa do gerente para devolver dinheiro.
    const semAutorizacao = await devolver(
      comoVendedor,
      v.id,
      [{ vendaItemId: item, quantidade: 1, destino: 'DEFEITO' }],
      pedido,
    );
    expect(semAutorizacao.status).toBe(422);
    expect(semAutorizacao.body.erro).toMatchObject({
      codigo: 'AUTORIZACAO_NECESSARIA',
      detalhes: { acoes: ['REEMBOLSO'] },
    });
    const autorizacao = await comoVendedor
      .post(`${API}/autorizacoes`)
      .send({ email: emailGerente, senha: SENHA_PADRAO, acoes: ['REEMBOLSO'] });
    expect(autorizacao.status, JSON.stringify(autorizacao.body)).toBe(201);
    const comDefeito = await devolverOk(
      comoVendedor,
      v.id,
      [{ vendaItemId: item, quantidade: 1, destino: 'DEFEITO' }],
      { ...pedido, autorizacaoId: autorizacao.body.id },
    );
    expect(comDefeito).toMatchObject({
      valorTotal: 4990,
      valorVale: 0,
      saldoVale: 0,
      valorReembolso: 4990,
      formaReembolso: { id: forma.DINHEIRO },
      reembolsoAutorizadoPor: { id: idGerente },
      itens: [{ quantidade: 1, destino: 'DEFEITO' }],
    });
    expect(await saldo(capa)).toBe(8); // o com defeito não volta
    // A autorização vale uma vez.
    const reuso = await devolver(comoVendedor, v.id, [{ vendaItemId: item, quantidade: 1 }], {
      ...pedido,
      autorizacaoId: autorizacao.body.id,
    });
    expect(reuso.status).toBe(422);
    expect(reuso.body.erro.codigo).toBe('AUTORIZACAO_INVALIDA');

    // Devolução em dinheiro não gera vale.
    const semVale = await vale(comDefeito.numero);
    expect(semVale.status).toBe(422);
    expect(semVale.body.erro.mensagem).toContain('dinheiro');

    // Gerente devolve dinheiro direto.
    const gerente = await devolverOk(comoGerente, v.id, [{ vendaItemId: item, quantidade: 1 }], {
      restituicao: 'REEMBOLSO',
      formaReembolsoId: forma.PIX,
    });
    expect(gerente).toMatchObject({ valorReembolso: 4990, reembolsoAutorizadoPor: null });
    expect(await saldo(capa)).toBe(9);
    const semForma = await devolver(comoGerente, v.id, [{ vendaItemId: item, quantidade: 1 }], {
      restituicao: 'REEMBOLSO',
    });
    expect(semForma.status).toBe(400);
  });
});

describe('fechamento e relatórios', () => {
  it('devoluções descontam do faturamento no dia em que acontecem; defeito vira perda', async () => {
    const consultar = async () => {
      const r = await comoGerente
        .get(`${API}/relatorios/resumo`)
        .query({ de: hoje(), ate: hoje() });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body;
    };
    const movimento = async () =>
      (await comoGerente.get(`${API}/relatorios/movimento`).query({ de: hoje(), ate: hoje() }))
        .body;
    const fechamento = async () =>
      (await comoGerente.get(`${API}/vendas`).query({ de: hoje(), ate: hoje() })).body.resumo;
    const antes = await consultar();
    const movAntes = await movimento();
    const fechAntes = await fechamento();

    const capa = await novoItem(4990);
    const v = await vender(comoGerente, [{ variacaoId: capa, quantidade: 2, precoUnitario: 4990 }]);
    const item = v.itens[0]!.id;
    await devolverOk(comoGerente, v.id, [{ vendaItemId: item, quantidade: 1 }]);
    await devolverOk(
      comoGerente,
      v.id,
      [{ vendaItemId: item, quantidade: 1, destino: 'DEFEITO' }],
      {
        restituicao: 'REEMBOLSO',
        formaReembolsoId: forma.DINHEIRO,
      },
    );
    const depois = await consultar();

    const dif = (campo: string) => depois.vendas[campo] - antes.vendas[campo];
    expect({
      vendas: dif('vendas'),
      bruto: dif('bruto'),
      devolucoes: dif('devolucoes'),
      unidadesDevolvidas: dif('unidadesDevolvidas'),
      unidades: dif('unidades'),
      faturamento: dif('faturamento'),
      custo: dif('custo'),
      lucroBruto: dif('lucroBruto'),
    }).toEqual({
      vendas: 1,
      bruto: 9980,
      devolucoes: 9980,
      unidadesDevolvidas: 2,
      unidades: 0,
      faturamento: 0,
      custo: 0,
      lucroBruto: 0,
    });
    expect(depois.perdas.devolucoesDefeito.unidades - antes.perdas.devolucoesDefeito.unidades).toBe(
      1,
    );
    expect(depois.perdas.devolucoesDefeito.custo - antes.perdas.devolucoesDefeito.custo).toBe(1500);
    expect(depois.perdas.total.custo - antes.perdas.total.custo).toBe(1500);

    // Movimento: só a unidade inteira voltou ao estoque.
    const linha = (m: { linhas: { tipo: string; unidades: number }[] }) =>
      m.linhas.find((l) => l.tipo === 'DEVOLUCAO')?.unidades ?? 0;
    const mov = await movimento();
    expect(linha(mov) - linha(movAntes)).toBe(1);
    expect(mov.saldoFinal - movAntes.saldoFinal).toBe(10 - 2 + 1);

    // Ranking: vendeu 2 e devolveram 2 — nada vendido; 1 perda.
    const ranking = await comoGerente
      .get(`${API}/relatorios/produtos`)
      .query({ de: hoje(), ate: hoje(), ordem: 'PERDAS', porPagina: 100 });
    const doItem = ranking.body.itens.find(
      (l: { variacao: { id: string } }) => l.variacao.id === capa,
    );
    expect(doItem).toMatchObject({ vendidos: 0, faturamento: 0, custo: 0, perdas: 1 });

    // Fechamento do dia: a venda, a devolução e o dinheiro que saiu da gaveta.
    const fech = await fechamento();
    expect(fech.total - fechAntes.total).toBe(9980);
    expect(fech.devolucoes.quantidade - fechAntes.devolucoes.quantidade).toBe(2);
    expect(fech.devolucoes.valor - fechAntes.devolucoes.valor).toBe(9980);
    expect(fech.devolucoes.valorVale - fechAntes.devolucoes.valorVale).toBe(4990);
    const dinheiro = (f: {
      devolucoes: { reembolsosPorForma: { formaPagamento: { id: string }; total: number }[] };
    }) =>
      f.devolucoes.reembolsosPorForma.find((x) => x.formaPagamento.id === forma.DINHEIRO)?.total ??
      0;
    expect(dinheiro(fech) - dinheiro(fechAntes)).toBe(4990);
  });

  it('a devolução conta no dia em que foi feita, não no da venda', async () => {
    const capa = await novoItem(4990);
    const v = await vender(comoGerente, [{ variacaoId: capa, quantidade: 1, precoUnitario: 4990 }]);
    const d = await devolverOk(comoGerente, v.id, [{ vendaItemId: v.itens[0]!.id, quantidade: 1 }]);
    // Leva a venda para 5 dias atrás (a devolução fica hoje).
    await amb.banco.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update vendas set criado_em = criado_em - interval '5 days' where id = ${v.id}`,
      );
      await tx.execute(sql`update movimentacoes set ocorrido_em = ocorrido_em - interval '5 days'
        where origem_tipo = 'VENDA' and origem_id = ${v.id}`);
    });
    const dia = new Date(Date.now() - 5 * 86_400_000).toLocaleDateString('en-CA', {
      timeZone: 'America/Sao_Paulo',
    });
    const filtro = { modeloAparelhoId: id.iphone13 };
    const naquele = await comoGerente
      .get(`${API}/relatorios/vendas`)
      .query({ de: dia, ate: hoje(), agrupar: 'DIA', ...filtro });
    const grupo = (data: string) =>
      naquele.body.grupos.find((g: { inicio: string }) => g.inicio === data);
    expect(grupo(dia)).toMatchObject({ vendas: 1, faturamento: 4990, devolucoes: 0 });
    expect(grupo(hoje()).devolucoes).toBeGreaterThanOrEqual(4990);
    expect(d.valorTotal).toBe(4990);
  });
});

/** Resumo de um par de respostas para a mensagem de falha. */
const resumoPar = (
  rotulo: string,
  ...respostas: { status: number; body: { erro?: unknown; status?: unknown } }[]
) =>
  `${rotulo}: ${respostas.map((r) => `${r.status} ${JSON.stringify(r.body.erro ?? r.body.status)}`).join(' | ')}`;

describe('cancelamento ao mesmo tempo que outra operação (D5, D6, D8)', () => {
  it('cancelar a devolução e pagar uma venda com o vale dela ao mesmo tempo: só uma das duas acontece', async () => {
    const capa = await novoItem(4990, 20);
    const outra = await novoItem(4990, 20);
    const devolvidas: Devolucao[] = [];
    for (let k = 0; k < 4; k++) {
      const v = await vender(comoGerente, [
        { variacaoId: capa, quantidade: 1, precoUnitario: 4990 },
      ]);
      devolvidas.push(
        await devolverOk(comoGerente, v.id, [{ vendaItemId: v.itens[0]!.id, quantidade: 1 }]),
      );
    }
    expect(await saldo(capa)).toBe(20);

    // Para cada vale: o gerente cancela a devolução enquanto o caixa paga uma venda com ele.
    const respostas = await Promise.all(
      devolvidas.flatMap((d) => [
        comoGerente
          .post(`${API}/devolucoes/${d.id}/cancelar`)
          .send({ motivo: 'Registrada errado' }),
        venderBruto(comoVendedor, [{ variacaoId: outra, quantidade: 1, precoUnitario: 4990 }], {
          vales: [{ devolucaoId: d.id, valor: 4990 }],
        }),
      ]),
    );

    let capaEsperada = 20;
    let outraEsperada = 20;
    for (const [k, d] of devolvidas.entries()) {
      const cancelamento = respostas[2 * k]!;
      const venda = respostas[2 * k + 1]!;
      const resumo = resumoPar(`devolução ${d.numero}`, cancelamento, venda);
      expect(
        [cancelamento.status === 200, venda.status === 201].filter(Boolean),
        resumo,
      ).toHaveLength(1);
      const detalhe = (await comoGerente.get(`${API}/devolucoes/${d.id}`)).body as Devolucao;
      if (cancelamento.status === 200) {
        // O vale deixou de valer antes de a venda o usar.
        expect(venda.status, resumo).toBe(422);
        expect(venda.body.erro.codigo, resumo).toBe('VALE_INVALIDO');
        expect(detalhe).toMatchObject({ status: 'CANCELADA', saldoVale: 0, usosVale: [] });
        capaEsperada -= 1; // a unidade devolvida sai de novo
      } else {
        // A venda usou o vale antes: a devolução não pode mais ser cancelada.
        expect(cancelamento.status, resumo).toBe(422);
        expect(cancelamento.body.erro.codigo, resumo).toBe('VALE_USADO');
        expect(detalhe).toMatchObject({
          status: 'CONFIRMADA',
          saldoVale: 0,
          usosVale: [{ venda: { id: venda.body.id, status: 'FINALIZADA' }, valor: 4990 }],
        });
        outraEsperada -= 1;
      }
    }
    expect(await saldo(capa)).toBe(capaEsperada);
    expect(await saldo(outra)).toBe(outraEsperada);
    // Nenhuma venda finalizada ficou paga com vale de devolução cancelada.
    const { rows } = await amb.banco.execute<{ n: number }>(sql`
      select count(*)::int as n from vendas_vales vv
        join vendas v on v.id = vv.venda_id
        join devolucoes d on d.id = vv.devolucao_id
       where v.status = 'FINALIZADA' and d.status = 'CANCELADA'`);
    expect(rows[0]!.n).toBe(0);
    expect((await comoGerente.get(`${API}/estoque/conferencia`)).body.divergencias).toEqual([]);
  });

  it('cancelar a venda e devolver dela ao mesmo tempo: só uma das duas acontece', async () => {
    const capa = await novoItem(4990, 20);
    const vendas: Venda[] = [];
    for (let k = 0; k < 4; k++) {
      vendas.push(
        await vender(comoGerente, [{ variacaoId: capa, quantidade: 2, precoUnitario: 4990 }]),
      );
    }
    expect(await saldo(capa)).toBe(12);

    // Para cada venda: o gerente cancela enquanto o vendedor devolve uma unidade.
    const respostas = await Promise.all(
      vendas.flatMap((v) => [
        comoGerente.post(`${API}/vendas/${v.id}/cancelar`).send({ motivo: 'Cliente desistiu' }),
        devolver(comoVendedor, v.id, [{ vendaItemId: v.itens[0]!.id, quantidade: 1 }]),
      ]),
    );

    let esperado = 12;
    for (const [k, v] of vendas.entries()) {
      const cancelamento = respostas[2 * k]!;
      const devolucao = respostas[2 * k + 1]!;
      const resumo = resumoPar(`venda ${v.numero}`, cancelamento, devolucao);
      expect(
        [cancelamento.status === 200, devolucao.status === 201].filter(Boolean),
        resumo,
      ).toHaveLength(1);
      const detalhe = await venda(v.id);
      if (cancelamento.status === 200) {
        expect(devolucao.status, resumo).toBe(422);
        expect(devolucao.body.erro.codigo, resumo).toBe('VENDA_CANCELADA');
        expect(detalhe).toMatchObject({ status: 'CANCELADA', devolucoes: [] });
        esperado += 2; // as duas unidades voltam pelo estorno da venda
      } else {
        expect(cancelamento.status, resumo).toBe(422);
        expect(cancelamento.body.erro.codigo, resumo).toBe('VENDA_COM_DEVOLUCAO');
        expect(detalhe.status).toBe('FINALIZADA');
        expect(detalhe.devolucoes).toMatchObject([{ status: 'CONFIRMADA' }]);
        esperado += 1; // só a unidade devolvida volta
      }
    }
    // Nunca as duas coisas: o estoque não sobe além do que foi vendido.
    expect(await saldo(capa)).toBe(esperado);
    expect((await comoGerente.get(`${API}/estoque/conferencia`)).body.divergencias).toEqual([]);
  });

  it('dois cancelamentos da mesma devolução ao mesmo tempo: um vence e o estorno não se repete (E7)', async () => {
    const capa = await novoItem(4990, 20);
    const devolvidas: Devolucao[] = [];
    for (let k = 0; k < 3; k++) {
      const v = await vender(comoGerente, [
        { variacaoId: capa, quantidade: 2, precoUnitario: 4990 },
      ]);
      devolvidas.push(
        await devolverOk(comoGerente, v.id, [{ vendaItemId: v.itens[0]!.id, quantidade: 2 }]),
      );
    }
    expect(await saldo(capa)).toBe(20);

    const respostas = await Promise.all(
      devolvidas.flatMap((d) =>
        [0, 1].map(() =>
          comoGerente.post(`${API}/devolucoes/${d.id}/cancelar`).send({ motivo: 'Em dobro' }),
        ),
      ),
    );
    for (const [k, d] of devolvidas.entries()) {
      const par = respostas.slice(2 * k, 2 * k + 2);
      const resumo = resumoPar(`devolução ${d.numero}`, ...par);
      expect(par.map((r) => r.status).sort(), resumo).toEqual([200, 409]);
      expect(par.find((r) => r.status === 409)!.body.erro.codigo, resumo).toBe('JA_CANCELADA');
    }
    const { rows } = await amb.banco.execute<{ devolucoes: number; estornos: number }>(sql`
      select count(*) filter (where tipo = 'DEVOLUCAO')::int as devolucoes,
             count(*) filter (where tipo = 'ESTORNO')::int as estornos
        from movimentacoes
       where origem_tipo = 'DEVOLUCAO' and origem_id in ${devolvidas.map((d) => d.id)}`);
    expect(rows[0]).toEqual({ devolucoes: 3, estornos: 3 });
    expect(await saldo(capa)).toBe(14);
    expect((await comoGerente.get(`${API}/estoque/conferencia`)).body.divergencias).toEqual([]);
  });
});

describe('histórico imutável no banco', () => {
  /** O gatilho recusa com P0H01; a mensagem diz qual tabela e qual operação. */
  async function recusado(comando: ReturnType<typeof sql>, mensagem: string | RegExp) {
    await expect(amb.banco.execute(comando)).rejects.toMatchObject({
      cause: expect.objectContaining({
        code: 'P0H01',
        message: typeof mensagem === 'string' ? mensagem : expect.stringMatching(mensagem),
      }),
    });
  }

  it('itens devolvidos e vales usados: o banco recusa UPDATE, DELETE e TRUNCATE', async () => {
    const capa = await novoItem(4990);
    const v = await vender(comoGerente, [{ variacaoId: capa, quantidade: 2, precoUnitario: 4990 }]);
    const d = await devolverOk(comoGerente, v.id, [{ vendaItemId: v.itens[0]!.id, quantidade: 2 }]);
    await vender(comoGerente, [{ variacaoId: capa, quantidade: 1, precoUnitario: 4990 }], {
      vales: [{ devolucaoId: d.id, valor: 4990 }],
    });

    const somenteInsercao = (tabela: string, operacao: string) =>
      `A tabela "${tabela}" é somente-inserção: ${operacao} não é permitido`;
    await recusado(
      sql`update devolucoes_itens set quantidade = 1, valor = 1 where devolucao_id = ${d.id}`,
      somenteInsercao('devolucoes_itens', 'UPDATE'),
    );
    await recusado(
      sql`delete from devolucoes_itens where devolucao_id = ${d.id}`,
      somenteInsercao('devolucoes_itens', 'DELETE'),
    );
    await recusado(sql`truncate devolucoes_itens`, somenteInsercao('devolucoes_itens', 'TRUNCATE'));
    await recusado(
      sql`update vendas_vales set valor = 1 where devolucao_id = ${d.id}`,
      somenteInsercao('vendas_vales', 'UPDATE'),
    );
    await recusado(
      sql`delete from vendas_vales where devolucao_id = ${d.id}`,
      somenteInsercao('vendas_vales', 'DELETE'),
    );
    await recusado(sql`truncate vendas_vales`, somenteInsercao('vendas_vales', 'TRUNCATE'));

    // Nada mudou.
    const usado = (await comoGerente.get(`${API}/devolucoes/${d.id}`)).body as Devolucao;
    expect(usado).toMatchObject({ valorTotal: 9980, saldoVale: 4990, itens: [{ quantidade: 2 }] });
    expect(usado.usosVale).toHaveLength(1);
  });

  it('devolução: só o cancelamento, uma vez; nunca excluída nem esvaziada', async () => {
    const capa = await novoItem(4990);
    const v = await vender(comoGerente, [{ variacaoId: capa, quantidade: 1, precoUnitario: 4990 }]);
    const d = await devolverOk(comoGerente, v.id, [{ vendaItemId: v.itens[0]!.id, quantidade: 1 }]);
    const soCancelamento = /^Devolução confirmada só pode ser cancelada, uma única vez$/;

    // Confirmada: valores e restituição não mudam, nem junto com o cancelamento.
    await recusado(
      sql`update devolucoes set valor_total = 1, valor_vale = 1 where id = ${d.id}`,
      soCancelamento,
    );
    await recusado(
      sql`update devolucoes set status = 'CANCELADA', cancelado_por = ${idGerente},
          cancelado_em = now(), motivo_cancelamento = 'x', valor_vale = 0 where id = ${d.id}`,
      soCancelamento,
    );
    await recusado(
      sql`delete from devolucoes where id = ${d.id}`,
      /^Devolução não pode ser excluída, apenas cancelada$/,
    );
    // CASCADE para passar da chave estrangeira: quem recusa é o gatilho da própria tabela.
    await recusado(
      sql`truncate devolucoes cascade`,
      'A tabela "devolucoes" é somente-inserção: TRUNCATE não é permitido',
    );

    // Cancelada pelo caminho certo, não volta a valer nem muda de novo.
    const c = await comoGerente
      .post(`${API}/devolucoes/${d.id}/cancelar`)
      .send({ motivo: 'Registrada errado' });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    await recusado(
      sql`update devolucoes set status = 'CONFIRMADA', cancelado_por = null, cancelado_em = null,
          motivo_cancelamento = null where id = ${d.id}`,
      soCancelamento,
    );
    await recusado(
      sql`update devolucoes set motivo_cancelamento = 'Outro motivo' where id = ${d.id}`,
      soCancelamento,
    );
    const depois = (await comoGerente.get(`${API}/devolucoes/${d.id}`)).body;
    expect(depois).toMatchObject({
      status: 'CANCELADA',
      valorTotal: 4990,
      valorVale: 4990,
      cancelamento: { motivo: 'Registrada errado' },
    });
  });
});
