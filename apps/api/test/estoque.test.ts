import { randomUUID } from 'node:crypto';
import { permissoesDoPapel } from '@loja/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Contexto } from '../src/comum/contexto.js';
import { BANCO, type Banco } from '../src/db/banco.js';
import { custoDeCentavos } from '../src/modulos/estoque/custo.js';
import { EstoqueService } from '../src/modulos/estoque/estoque.service.js';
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
/** Gerente operando na loja L01. */
let comoGerente: Agente;
/** O mesmo gerente, noutra sessão, operando na loja L02. */
let comoGerenteL02: Agente;
let comoVendedor: Agente;
let comoOutraEmpresa: Agente;
let gerenteId: string;

const id = {
  capinhas: '',
  cor: {} as Record<string, string>,
  modelo: {} as Record<string, string>,
  fornecedor: '',
};
let contadorProdutos = 0;

/** Cria um produto com uma variação por cor (iPhone 13) e devolve os ids pela cor. */
async function novoProduto(cores: string[]): Promise<Record<string, string>> {
  const r = await comoGerente.post(`${API}/produtos`).send({
    nome: `Capinha Estoque ${++contadorProdutos}`,
    categoriaId: id.capinhas,
    precoVenda: 4990,
    variacoes: cores.map((c) => ({
      corId: id.cor[c],
      compatibilidades: [{ modeloAparelhoId: id.modelo['iPhone 13'] }],
    })),
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return Object.fromEntries(
    r.body.variacoes.map((v: { id: string; cor: { nome: string } }) => [v.cor.nome, v.id]),
  );
}

interface Saldo {
  quantidade: number;
  custoMedio: number | null;
  ultimoCusto: number | null;
  loja: { codigo: string };
}

async function saldo(variacaoId: string, loja = 'L01', agente = comoGerente): Promise<Saldo> {
  const r = await agente.get(`${API}/estoque/variacoes/${variacaoId}`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.lojas.find((l: Saldo) => l.loja.codigo === loja);
}

async function entrada(
  itens: { variacaoId: string; quantidade: number; custoUnitario: number }[],
  extra: Record<string, unknown> = {},
  agente = comoGerente,
) {
  return agente.post(`${API}/entradas`).send({ itens, ...extra });
}

async function saida(
  itens: { variacaoId: string; quantidade: number }[],
  extra: Record<string, unknown> = {},
  agente = comoGerente,
) {
  return agente.post(`${API}/saidas`).send({ motivo: 'AVARIA', itens, ...extra });
}

async function extrato(variacaoId: string, agente = comoGerente) {
  const r = await agente.get(`${API}/estoque/variacoes/${variacaoId}/movimentacoes`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.itens as {
    id: string;
    tipo: string;
    quantidade: number;
    saldoApos: number;
    custoUnitario: number | null;
    estornaId: string | null;
    estornada: boolean;
    origem: { tipo: string; numero: number; descricao: string };
    autorizadoPor: { id: string } | null;
  }[];
}

beforeAll(async () => {
  amb = await criarAmbiente();
  empresa = await criarEmpresa(amb.banco, { lojas: ['L01', 'L02'] });
  const gerente = await criarUsuario(amb.banco, {
    empresaId: empresa.empresaId,
    papel: 'GERENTE',
    lojaIds: empresa.lojaIds,
  });
  gerenteId = gerente.id;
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
  for (const c of (await comoGerente.get(`${API}/cores`)).body) id.cor[c.nome] = c.id;
  for (const nome of ['iPhone 13', 'iPhone 14']) {
    const r = await comoGerente.get(`${API}/aparelhos/modelos`).query({ busca: nome });
    id.modelo[nome] = r.body.itens.find((m: { nome: string }) => m.nome === nome).id;
  }
  id.fornecedor = (
    await comoGerente.post(`${API}/fornecedores`).send({ razaoSocial: 'Distribuidora Capas' })
  ).body.id;
});
afterAll(() => amb.fechar());

describe('entradas e custo médio', () => {
  it('soma ao saldo, numera por loja e calcula o custo médio ponderado (C1)', async () => {
    const v = await novoProduto(['Preto']);
    const r1 = await entrada([{ variacaoId: v.Preto!, quantidade: 10, custoUnitario: 1000 }], {
      fornecedorId: id.fornecedor,
      numeroNf: '1234',
      dataDocumento: '2026-12-01',
    });
    expect(r1.status, JSON.stringify(r1.body)).toBe(201);
    expect(r1.body).toMatchObject({
      numero: 1,
      status: 'CONFIRMADA',
      fornecedor: { nome: 'Distribuidora Capas' },
      numeroNf: '1234',
      dataDocumento: '2026-12-01',
      quantidadeItens: 1,
      quantidadeUnidades: 10,
      valorTotal: 10000,
      itens: [{ quantidade: 10, custoUnitario: 1000, total: 10000 }],
    });
    expect(r1.body.itens[0].variacao.descricao).toMatch(
      /^Capinha Estoque \d+ · Preto · iPhone 13$/,
    );

    const r2 = await entrada([{ variacaoId: v.Preto!, quantidade: 30, custoUnitario: 1400 }]);
    expect(r2.body.numero).toBe(2);
    expect(await saldo(v.Preto!)).toMatchObject({
      quantidade: 40,
      custoMedio: 1300,
      ultimoCusto: 1400,
    });
    expect(await saldo(v.Preto!, 'L02')).toMatchObject({ quantidade: 0 });

    // A numeração é por loja.
    const r3 = await entrada(
      [{ variacaoId: v.Preto!, quantidade: 1, custoUnitario: 1000 }],
      {},
      comoGerenteL02,
    );
    expect(r3.body.numero).toBe(1);

    const mov = await extrato(v.Preto!);
    expect(mov.map((m) => [m.tipo, m.quantidade, m.saldoApos])).toEqual([
      ['ENTRADA', 30, 40],
      ['ENTRADA', 10, 10],
    ]);
    expect(mov[1]!.origem.descricao).toBe('Entrada 1 · NF 1234 · Distribuidora Capas');
  });

  it('a consulta do catálogo mostra o saldo da loja; custo só para quem movimenta', async () => {
    const v = await novoProduto(['Branco', 'Rosa']);
    await entrada([{ variacaoId: v.Branco!, quantidade: 3, custoUnitario: 800 }]);

    const doGerente = await comoGerente.get(`${API}/variacoes/${v.Branco}`);
    expect(doGerente.body.estoque).toEqual({
      quantidade: 3,
      minimo: null,
      maximo: null,
      custoMedio: 800,
      localizacao: null,
    });
    const doVendedor = await comoVendedor.get(`${API}/variacoes/${v.Branco}`);
    expect(doVendedor.body.estoque).toEqual({
      quantidade: 3,
      minimo: null,
      maximo: null,
      custoMedio: null,
      localizacao: null,
    });

    const sku = doGerente.body.produto.nome;
    const com = await comoVendedor.get(`${API}/variacoes`).query({ busca: sku, estoque: 'COM' });
    expect(com.body.itens.map((i: { id: string }) => i.id)).toEqual([v.Branco]);
    const sem = await comoVendedor.get(`${API}/variacoes`).query({ busca: sku, estoque: 'SEM' });
    expect(sem.body.itens.map((i: { id: string }) => i.id)).toEqual([v.Rosa]);
    const produto = await comoVendedor.get(`${API}/produtos/${doGerente.body.produto.id}`);
    expect(
      produto.body.variacoes.map((x: { estoque: { quantidade: number } }) => x.estoque.quantidade),
    ).toEqual([3, 0]);
  });

  it('o vendedor vê a entrada, mas sem custo (lista e detalhe); gerente e administrador veem', async () => {
    const v = await novoProduto(['Marrom']);
    const r = await entrada([{ variacaoId: v.Marrom!, quantidade: 4, custoUnitario: 1250 }], {
      fornecedorId: id.fornecedor,
      numeroNf: 'CUSTO-1',
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const admin = await criarUsuario(amb.banco, { empresaId: empresa.empresaId, papel: 'ADMIN' });
    const comoAdmin = await amb.logar(admin.email);
    await comoAdmin.put(`${API}/auth/sessao/loja`).send({ lojaId: empresa.lojaIds[0] });

    const naLista = async (agente: Agente) => {
      const lista = await agente.get(`${API}/entradas`).query({ variacaoId: v.Marrom });
      expect(lista.status, JSON.stringify(lista.body)).toBe(200);
      expect(lista.body.itens).toHaveLength(1);
      return lista.body.itens[0];
    };
    const detalhe = async (agente: Agente) => {
      const d = await agente.get(`${API}/entradas/${r.body.id}`);
      expect(d.status, JSON.stringify(d.body)).toBe(200);
      return d.body;
    };

    expect(await naLista(comoVendedor)).toMatchObject({ numeroNf: 'CUSTO-1', valorTotal: null });
    const doVendedor = await detalhe(comoVendedor);
    expect(doVendedor).toMatchObject({
      numeroNf: 'CUSTO-1',
      quantidadeUnidades: 4,
      valorTotal: null,
      itens: [{ quantidade: 4, custoUnitario: null, total: null }],
    });
    // O atalho "Imprimir etiquetas" continua funcionando: o vendedor recebe SKU e quantidade.
    expect(doVendedor.itens[0].variacao.id).toBe(v.Marrom);

    for (const agente of [comoGerente, comoAdmin]) {
      expect(await naLista(agente)).toMatchObject({ valorTotal: 5000 });
      expect(await detalhe(agente)).toMatchObject({
        valorTotal: 5000,
        itens: [{ quantidade: 4, custoUnitario: 1250, total: 5000 }],
      });
    }
  });

  it('valida itens, fornecedor e permissão', async () => {
    const v = await novoProduto(['Verde']);
    const item = { variacaoId: v.Verde!, quantidade: 1, custoUnitario: 100 };

    expect((await entrada([item], {}, comoVendedor)).status).toBe(403);
    expect((await comoVendedor.get(`${API}/entradas`)).status).toBe(200);

    const repetido = await entrada([item, item]);
    expect(repetido.status).toBe(400);
    expect(repetido.body.erro.detalhes[0].mensagem).toMatch(/repetido/);

    const outraEmpresa = await entrada([item], {}, comoOutraEmpresa);
    expect(outraEmpresa.status).toBe(422);
    expect(outraEmpresa.body.erro.codigo).toBe('VARIACAO_INVALIDA');

    await comoGerente.patch(`${API}/variacoes/${v.Verde}`).send({ ativo: false });
    const inativa = await entrada([item]);
    expect(inativa.status).toBe(422);
    expect(inativa.body.erro.codigo).toBe('VARIACAO_INATIVA');
    // Item inativo ainda pode sair (baixar sobras).
    expect(
      (await saida([{ variacaoId: v.Verde!, quantidade: 1 }], { autorizarNegativo: true })).status,
    ).toBe(201);
  });
});

describe('saídas', () => {
  it('bloqueia saldo negativo; o gerente pode autorizar e fica registrado (E4)', async () => {
    const v = await novoProduto(['Azul']);
    await entrada([{ variacaoId: v.Azul!, quantidade: 2, custoUnitario: 500 }]);

    const negada = await saida([{ variacaoId: v.Azul!, quantidade: 3 }]);
    expect(negada.status).toBe(422);
    expect(negada.body.erro).toMatchObject({
      codigo: 'ESTOQUE_INSUFICIENTE',
      detalhes: { itens: [{ saldo: 2, quantidade: 3 }] },
    });
    expect((await saldo(v.Azul!)).quantidade).toBe(2);

    const autorizada = await saida([{ variacaoId: v.Azul!, quantidade: 3 }], {
      autorizarNegativo: true,
      observacao: 'Caiu da vitrine',
    });
    expect(autorizada.status, JSON.stringify(autorizada.body)).toBe(201);
    expect(autorizada.body).toMatchObject({
      motivo: 'AVARIA',
      observacao: 'Caiu da vitrine',
      autorizadoPor: { id: gerenteId },
      itens: [{ quantidade: 3, custoUnitario: 500 }],
    });
    expect((await saldo(v.Azul!)).quantidade).toBe(-1);
    const [mov] = await extrato(v.Azul!);
    expect(mov).toMatchObject({ tipo: 'SAIDA', quantidade: -3, saldoApos: -1 });
    expect(mov!.autorizadoPor).toMatchObject({ id: gerenteId });
    expect(mov!.origem.descricao).toBe(`Saída ${autorizada.body.numero} · Avaria / defeito`);
  });

  it('sai pelo custo médio do momento e não muda a média (C2)', async () => {
    const v = await novoProduto(['Lilás']);
    await entrada([{ variacaoId: v['Lilás']!, quantidade: 10, custoUnitario: 1000 }]);
    await entrada([{ variacaoId: v['Lilás']!, quantidade: 10, custoUnitario: 2000 }]);
    const r = await saida([{ variacaoId: v['Lilás']!, quantidade: 4 }], { motivo: 'USO_INTERNO' });
    expect(r.body.itens[0].custoUnitario).toBe(1500);
    expect(await saldo(v['Lilás']!)).toMatchObject({ quantidade: 16, custoMedio: 1500 });
    // O vendedor vê a saída, mas sem custo.
    const vista = await comoVendedor.get(`${API}/saidas/${r.body.id}`);
    expect(vista.body.itens[0].custoUnitario).toBeNull();
  });

  it('devolução ao fornecedor exige o fornecedor', async () => {
    const v = await novoProduto(['Amarelo']);
    const r = await saida([{ variacaoId: v.Amarelo!, quantidade: 1 }], {
      motivo: 'DEVOLUCAO_FORNECEDOR',
    });
    expect(r.status).toBe(400);
    expect(r.body.erro.detalhes[0].campo).toBe('fornecedorId');
  });
});

describe('cancelamentos (estornos — E2, E7)', () => {
  it('cancelar entrada estorna os itens e desfaz o efeito no custo médio', async () => {
    const v = await novoProduto(['Preto']);
    await entrada([{ variacaoId: v.Preto!, quantidade: 10, custoUnitario: 1000 }]);
    const cara = await entrada([{ variacaoId: v.Preto!, quantidade: 30, custoUnitario: 1400 }]);
    expect((await saldo(v.Preto!)).custoMedio).toBe(1300);

    const r = await comoGerente
      .post(`${API}/entradas/${cara.body.id}/cancelar`)
      .send({ motivo: 'Nota lançada em duplicidade' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({
      status: 'CANCELADA',
      cancelamento: { por: { id: gerenteId }, motivo: 'Nota lançada em duplicidade' },
    });
    expect(await saldo(v.Preto!)).toMatchObject({ quantidade: 10, custoMedio: 1000 });

    const [estorno, original] = await extrato(v.Preto!);
    expect(estorno).toMatchObject({ tipo: 'ESTORNO', quantidade: -30, saldoApos: 10 });
    expect(estorno!.estornaId).toBe(original!.id);
    expect(original!.estornada).toBe(true);
    expect(estorno!.origem.descricao).toMatch(/^Cancelamento: Entrada \d+$/);

    const deNovo = await comoGerente
      .post(`${API}/entradas/${cara.body.id}/cancelar`)
      .send({ motivo: 'De novo' });
    expect(deNovo.status).toBe(409);
    expect(deNovo.body.erro.codigo).toBe('JA_CANCELADA');
    // Só a loja do documento o enxerga.
    expect((await comoGerenteL02.get(`${API}/entradas/${cara.body.id}`)).status).toBe(404);
  });

  it('cancelar entrada cujas unidades já saíram exige autorização', async () => {
    const v = await novoProduto(['Rosa']);
    const e = await entrada([{ variacaoId: v.Rosa!, quantidade: 5, custoUnitario: 500 }]);
    await saida([{ variacaoId: v.Rosa!, quantidade: 3 }]);

    const negada = await comoGerente
      .post(`${API}/entradas/${e.body.id}/cancelar`)
      .send({ motivo: 'Fornecedor errado' });
    expect(negada.status).toBe(422);
    expect(negada.body.erro.codigo).toBe('ESTOQUE_INSUFICIENTE');

    const ok = await comoGerente
      .post(`${API}/entradas/${e.body.id}/cancelar`)
      .send({ motivo: 'Fornecedor errado', autorizarNegativo: true });
    expect(ok.status).toBe(200);
    expect((await saldo(v.Rosa!)).quantidade).toBe(-3);
  });

  it('cancelar saída devolve os itens pelo custo com que saíram', async () => {
    const v = await novoProduto(['Vermelho']);
    await entrada([{ variacaoId: v.Vermelho!, quantidade: 4, custoUnitario: 1000 }]);
    const s = await saida([{ variacaoId: v.Vermelho!, quantidade: 4 }], { motivo: 'PERDA' });
    // O saldo zerou; uma entrada nova a outro custo vira o custo médio.
    await entrada([{ variacaoId: v.Vermelho!, quantidade: 4, custoUnitario: 2000 }]);
    const r = await comoGerente
      .post(`${API}/saidas/${s.body.id}/cancelar`)
      .send({ motivo: 'Achei na gaveta' });
    expect(r.status).toBe(200);
    expect(await saldo(v.Vermelho!)).toMatchObject({ quantidade: 8, custoMedio: 1500 });
  });

  it('entrada e saída canceladas duas vezes ao mesmo tempo: uma vence e cada item tem um estorno só (L7)', async () => {
    const v = await novoProduto(['Preto', 'Branco']);
    await entrada([
      { variacaoId: v.Preto!, quantidade: 20, custoUnitario: 1000 },
      { variacaoId: v.Branco!, quantidade: 20, custoUnitario: 1000 },
    ]);
    const entradas = await Promise.all(
      Array.from({ length: 3 }, () =>
        entrada([
          { variacaoId: v.Preto!, quantidade: 2, custoUnitario: 1000 },
          { variacaoId: v.Branco!, quantidade: 1, custoUnitario: 1000 },
        ]),
      ),
    );
    const saidas = await Promise.all(
      Array.from({ length: 3 }, () =>
        saida([
          { variacaoId: v.Preto!, quantidade: 1 },
          { variacaoId: v.Branco!, quantidade: 2 },
        ]),
      ),
    );
    for (const r of [...entradas, ...saidas]) expect(r.status, JSON.stringify(r.body)).toBe(201);
    const docs = [
      ...entradas.map((r) => ({ rota: 'entradas', id: r.body.id as string })),
      ...saidas.map((r) => ({ rota: 'saidas', id: r.body.id as string })),
    ];

    const respostas = await Promise.all(
      docs.flatMap((d) =>
        [0, 1].map(() =>
          comoGerente
            .post(`${API}/${d.rota}/${d.id}/cancelar`)
            .send({ motivo: 'Cancelamento duplo' }),
        ),
      ),
    );
    docs.forEach((d, k) => {
      const par = respostas.slice(2 * k, 2 * k + 2);
      const resumo = `${d.rota} ${d.id}: ${par.map((r) => `${r.status} ${JSON.stringify(r.body.erro ?? r.body.status)}`).join(' | ')}`;
      expect(par.map((r) => r.status).sort(), resumo).toEqual([200, 409]);
      expect(par.find((r) => r.status === 409)!.body.erro.codigo, resumo).toBe('JA_CANCELADA');
    });

    // Cada movimentação original tem exatamente um estorno.
    const { rows } = await amb.banco.execute<{ originais: number; estornos: number }>(sql`
      select count(*) filter (where tipo <> 'ESTORNO')::int as originais,
             count(*) filter (where tipo = 'ESTORNO')::int as estornos
        from movimentacoes where origem_id in ${docs.map((d) => d.id)}`);
    expect(rows[0]).toEqual({ originais: 12, estornos: 12 });
    expect((await saldo(v.Preto!)).quantidade).toBe(20);
    expect((await saldo(v.Branco!)).quantidade).toBe(20);
    expect((await comoGerente.get(`${API}/estoque/conferencia`)).body.divergencias).toEqual([]);
  });

  it('o banco recusa um segundo estorno da mesma movimentação (movimentacoes_estorna_uk)', async () => {
    const v = await novoProduto(['Cinza']);
    const e = await entrada([{ variacaoId: v.Cinza!, quantidade: 3, custoUnitario: 500 }]);
    await entrada([{ variacaoId: v.Cinza!, quantidade: 3, custoUnitario: 500 }]);
    await comoGerente.post(`${API}/entradas/${e.body.id}/cancelar`).send({ motivo: 'Errada' });
    const [estorno] = await extrato(v.Cinza!);
    expect(estorno).toMatchObject({ tipo: 'ESTORNO', quantidade: -3, saldoApos: 3 });
    await expect(
      amb.banco.execute(sql`insert into movimentacoes
        (empresa_id, loja_id, variacao_id, tipo, quantidade, custo_unitario, saldo_apos,
         custo_medio_apos, origem_tipo, origem_id, usuario_id, estorna_id)
        values (${empresa.empresaId}, ${empresa.lojaIds[0]}, ${v.Cinza}, 'ESTORNO', -3, 0, 0, 0,
                'ENTRADA', ${e.body.id}, ${gerenteId}, ${estorno!.estornaId})`),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({ code: '23505', constraint: 'movimentacoes_estorna_uk' }),
    });
  });
});

describe('inventário', () => {
  it('ajusta cada item contado ao saldo do momento; o que não foi contado não muda', async () => {
    const v = await novoProduto(['Preto', 'Branco', 'Azul']);
    await entrada([
      { variacaoId: v.Preto!, quantidade: 10, custoUnitario: 1000 },
      { variacaoId: v.Branco!, quantidade: 5, custoUnitario: 1000 },
      { variacaoId: v.Azul!, quantidade: 7, custoUnitario: 1000 },
    ]);

    const inv = await comoGerente.post(`${API}/inventarios`).send({ descricao: 'Vitrine 1' });
    expect(inv.status).toBe(201);
    expect(inv.body).toMatchObject({ status: 'ABERTO', origem: 'MANUAL', descricao: 'Vitrine 1' });
    const url = `${API}/inventarios/${inv.body.id}`;

    await comoGerente.put(`${url}/itens`).send({
      itens: [
        { variacaoId: v.Preto!, quantidade: 8 },
        { variacaoId: v.Branco!, quantidade: 2 },
      ],
    });
    // Leitor de código de barras: cada leitura soma.
    for (let i = 0; i < 4; i++) {
      await comoGerente
        .put(`${url}/itens`)
        .send({ modo: 'SOMAR', itens: [{ variacaoId: v.Branco!, quantidade: 1 }] });
    }
    const aberto = await comoGerente.get(url);
    const porId = (lista: { variacao: { id: string } }[], x: string) =>
      lista.find((i) => i.variacao.id === x);
    expect(porId(aberto.body.itens, v.Preto!)).toMatchObject({
      quantidadeContada: 8,
      quantidadeSistema: 10,
      diferenca: -2,
    });
    expect(porId(aberto.body.itens, v.Branco!)).toMatchObject({
      quantidadeContada: 6,
      quantidadeSistema: 5,
      diferenca: 1,
    });
    expect(aberto.body.itensComDiferenca).toBe(2);

    // Venda/saída durante a contagem: o ajuste usa o saldo da hora de finalizar.
    await saida([{ variacaoId: v.Preto!, quantidade: 1 }]);
    const fim = await comoGerente.post(`${url}/finalizar`);
    expect(fim.status, JSON.stringify(fim.body)).toBe(200);
    expect(fim.body).toMatchObject({ status: 'FINALIZADO', finalizadoPor: { id: gerenteId } });
    expect(porId(fim.body.itens, v.Preto!)).toMatchObject({ quantidadeSistema: 9, diferenca: -1 });

    expect((await saldo(v.Preto!)).quantidade).toBe(8);
    expect((await saldo(v.Branco!)).quantidade).toBe(6);
    expect((await saldo(v.Azul!)).quantidade).toBe(7);
    const [ajuste] = await extrato(v.Branco!);
    expect(ajuste).toMatchObject({ tipo: 'AJUSTE', quantidade: 1, custoUnitario: 1000 });
    expect(ajuste!.origem.descricao).toBe(`Inventário ${inv.body.numero}`);

    const deNovo = await comoGerente.post(`${url}/finalizar`);
    expect(deNovo.status).toBe(409);
    expect(deNovo.body.erro.codigo).toBe('INVENTARIO_ENCERRADO');
  });

  it('contagem inicial com custo: o custo informado vira o custo médio', async () => {
    const v = await novoProduto(['Dourado']);
    const inv = await comoGerente.post(`${API}/inventarios`).send({});
    await comoGerente.put(`${API}/inventarios/${inv.body.id}/itens`).send({
      itens: [{ variacaoId: v.Dourado!, quantidade: 12, custoUnitario: 750 }],
    });
    await comoGerente.post(`${API}/inventarios/${inv.body.id}/finalizar`);
    expect(await saldo(v.Dourado!)).toMatchObject({ quantidade: 12, custoMedio: 750 });
  });

  it('inventário vazio não finaliza; cancelado não muda nada', async () => {
    const inv = await comoGerente.post(`${API}/inventarios`).send({});
    const vazio = await comoGerente.post(`${API}/inventarios/${inv.body.id}/finalizar`);
    expect(vazio.status).toBe(422);
    expect(vazio.body.erro.codigo).toBe('INVENTARIO_VAZIO');

    const v = await novoProduto(['Prateado']);
    await comoGerente
      .put(`${API}/inventarios/${inv.body.id}/itens`)
      .send({ itens: [{ variacaoId: v.Prateado!, quantidade: 50 }] });
    const cancelado = await comoGerente.post(`${API}/inventarios/${inv.body.id}/cancelar`);
    expect(cancelado.body.status).toBe('CANCELADO');
    expect((await saldo(v.Prateado!)).quantidade).toBe(0);
    const contar = await comoGerente
      .put(`${API}/inventarios/${inv.body.id}/itens`)
      .send({ itens: [{ variacaoId: v.Prateado!, quantidade: 1 }] });
    expect(contar.status).toBe(409);
  });
});

describe('mínimo, máximo e localização', () => {
  it('grava por loja e valida máximo ≥ mínimo', async () => {
    const v = await novoProduto(['Grafite']);
    const r = await comoGerente
      .patch(`${API}/estoque/variacoes/${v.Grafite}`)
      .send({ minimo: 2, maximo: 10, localizacao: 'Gaveta 3' });
    expect(r.status).toBe(200);
    expect(r.body.lojas.find((l: Saldo) => l.loja.codigo === 'L01')).toMatchObject({
      minimo: 2,
      maximo: 10,
      localizacao: 'Gaveta 3',
      quantidade: 0,
    });
    const ruim = await comoGerente
      .patch(`${API}/estoque/variacoes/${v.Grafite}`)
      .send({ maximo: 1 });
    expect(ruim.status).toBe(422);
    expect(ruim.body.erro.codigo).toBe('MAXIMO_MENOR_QUE_MINIMO');
  });

  it('a edição individual grava auditoria com antes e depois, como a edição em massa', async () => {
    const v = await novoProduto(['Cinza']);
    const sku = (await comoGerente.get(`${API}/variacoes/${v.Cinza}`)).body.sku;
    const registros = async () =>
      (
        await amb.banco.execute<{
          usuario_id: string;
          entidade_id: string;
          acao: string;
          antes: unknown;
          depois: unknown;
        }>(
          sql`select usuario_id, entidade_id, acao, antes, depois from auditoria
              where empresa_id = ${empresa.empresaId} and entidade = 'estoque_minimo_maximo'
                and antes->'itens'->0->>'sku' = ${sku}
              order by criado_em, id`,
        )
      ).rows;

    const primeira = await comoGerente
      .patch(`${API}/estoque/variacoes/${v.Cinza}`)
      .send({ minimo: 2, maximo: 8 });
    expect(primeira.status, JSON.stringify(primeira.body)).toBe(200);
    const segunda = await comoGerente
      .patch(`${API}/estoque/variacoes/${v.Cinza}`)
      .send({ localizacao: 'Vitrine 1' });
    expect(segunda.status).toBe(200);
    // Sem mudança, sem registro; recusada, também não.
    await comoGerente.patch(`${API}/estoque/variacoes/${v.Cinza}`).send({ minimo: 2 });
    await comoGerente.patch(`${API}/estoque/variacoes/${v.Cinza}`).send({ maximo: 1 });

    expect(await registros()).toEqual([
      {
        usuario_id: gerenteId,
        entidade_id: empresa.lojaIds[0],
        acao: 'ATUALIZAR',
        antes: { itens: [{ sku, minimo: null, maximo: null, localizacao: null }] },
        depois: { itens: [{ sku, minimo: 2, maximo: 8, localizacao: null }] },
      },
      {
        usuario_id: gerenteId,
        entidade_id: empresa.lojaIds[0],
        acao: 'ATUALIZAR',
        antes: { itens: [{ sku, minimo: 2, maximo: 8, localizacao: null }] },
        depois: { itens: [{ sku, minimo: 2, maximo: 8, localizacao: 'Vitrine 1' }] },
      },
    ]);
  });
});

describe('histórico e conferência (E2, E3)', () => {
  it('movimentações são somente-inserção', async () => {
    for (const comando of [
      sql`update movimentacoes set quantidade = 999`,
      sql`delete from movimentacoes`,
      sql`truncate movimentacoes`,
    ]) {
      await expect(amb.banco.execute(comando)).rejects.toMatchObject({
        cause: expect.objectContaining({ code: 'P0H01' }),
      });
    }
  });

  it('o banco recusa saldo negativo sem autorização registrada', async () => {
    const v = await novoProduto(['Bege']);
    await entrada([{ variacaoId: v.Bege!, quantidade: 1, custoUnitario: 100 }]);
    await expect(
      amb.banco.execute(sql`insert into movimentacoes
        (empresa_id, loja_id, variacao_id, tipo, quantidade, custo_unitario, saldo_apos,
         custo_medio_apos, origem_tipo, origem_id, usuario_id)
        values (${empresa.empresaId}, ${empresa.lojaIds[0]}, ${v.Bege}, 'SAIDA', -5, 0, -4, 0,
                'SAIDA', ${v.Bege}, ${gerenteId})`),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({ constraint: 'movimentacoes_negativo_ck' }),
    });
  });

  it('a conferência acusa saldo alterado por fora das movimentações', async () => {
    const limpa = await comoGerente.get(`${API}/estoque/conferencia`);
    expect(limpa.status).toBe(200);
    expect(limpa.body.divergencias).toEqual([]);
    expect(limpa.body.saldosVerificados).toBeGreaterThan(0);

    const v = await novoProduto(['Cinza']);
    await entrada([{ variacaoId: v.Cinza!, quantidade: 5, custoUnitario: 100 }]);
    await amb.banco.execute(sql`update estoques set quantidade = 6 where variacao_id = ${v.Cinza}`);
    const suja = await comoGerente.get(`${API}/estoque/conferencia`);
    expect(suja.body.divergencias).toEqual([
      expect.objectContaining({ saldo: 6, somaMovimentacoes: 5, ultimoSaldoApos: 5 }),
    ]);
    await amb.banco.execute(sql`update estoques set quantidade = 5 where variacao_id = ${v.Cinza}`);
    expect((await comoVendedor.get(`${API}/estoque/conferencia`)).status).toBe(403);
  });

  it('sem loja escolhida não há operação de estoque', async () => {
    const semLoja = await amb.logar(
      (
        await criarUsuario(amb.banco, {
          empresaId: empresa.empresaId,
          papel: 'GERENTE',
          lojaIds: empresa.lojaIds,
        })
      ).email,
    );
    const r = await semLoja.get(`${API}/entradas`);
    expect(r.status).toBe(422);
    expect(r.body.erro.codigo).toBe('LOJA_NAO_SELECIONADA');
    // O catálogo continua, só sem saldo.
    const c = await semLoja.get(`${API}/variacoes`).query({ porPagina: 1 });
    expect(c.body.itens[0].estoque).toBeNull();
  });
});

describe('concorrência (E5) e invariante (E3)', () => {
  it('20 saídas simultâneas de 1 unidade com saldo 10: 10 passam, 10 são recusadas', async () => {
    const v = await novoProduto(['Preto']);
    await entrada([{ variacaoId: v.Preto!, quantidade: 10, custoUnitario: 1000 }]);
    const respostas = await Promise.all(
      Array.from({ length: 20 }, () => saida([{ variacaoId: v.Preto!, quantidade: 1 }])),
    );
    const status = respostas.map((r) => r.status).sort();
    expect(status.filter((s) => s === 201)).toHaveLength(10);
    expect(status.filter((s) => s === 422)).toHaveLength(10);
    expect((await saldo(v.Preto!)).quantidade).toBe(0);
    const mov = await extrato(v.Preto!);
    // Saldo após de cada saída, do mais antigo ao mais novo: 9, 8, …, 0 (nenhum pulo).
    expect(
      mov
        .filter((m) => m.tipo === 'SAIDA')
        .map((m) => m.saldoApos)
        .reverse(),
    ).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  });

  it('documentos com os mesmos SKUs em ordens opostas não travam um ao outro', async () => {
    const v = await novoProduto(['Branco', 'Azul']);
    const ida = [
      { variacaoId: v.Branco!, quantidade: 1, custoUnitario: 100 },
      { variacaoId: v.Azul!, quantidade: 1, custoUnitario: 100 },
    ];
    const volta = [...ida].reverse();
    const respostas = await Promise.all(
      Array.from({ length: 16 }, (_, i) => entrada(i % 2 ? ida : volta)),
    );
    expect(respostas.map((r) => r.status)).toEqual(Array(16).fill(201));
    expect((await saldo(v.Branco!)).quantidade).toBe(16);
    expect((await saldo(v.Azul!)).quantidade).toBe(16);
    // Mesmo custo em todas: a média não pode ter mudado.
    expect((await saldo(v.Azul!)).custoMedio).toBe(100);
  });

  it('operações misturadas em paralelo mantêm saldo = soma das movimentações', async () => {
    const v = await novoProduto(['Preto', 'Branco', 'Azul', 'Rosa']);
    const ids = Object.values(v);
    await entrada(ids.map((x) => ({ variacaoId: x, quantidade: 20, custoUnitario: 1000 })));
    const entradasFeitas = await Promise.all(
      ids.map((x, i) => entrada([{ variacaoId: x, quantidade: 5, custoUnitario: 1200 + i }])),
    );
    const inv = await comoGerente.post(`${API}/inventarios`).send({});
    await comoGerente.put(`${API}/inventarios/${inv.body.id}/itens`).send({
      itens: ids.map((x) => ({ variacaoId: x, quantidade: 15 })),
    });

    const operacoes = [
      ...Array.from({ length: 30 }, (_, i) =>
        saida([{ variacaoId: ids[i % ids.length]!, quantidade: 1 + (i % 3) }]),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        entrada([
          { variacaoId: ids[i % ids.length]!, quantidade: 2, custoUnitario: 900 },
          { variacaoId: ids[(i + 1) % ids.length]!, quantidade: 1, custoUnitario: 1100 },
        ]),
      ),
      ...entradasFeitas.map((e) =>
        comoGerente
          .post(`${API}/entradas/${e.body.id}/cancelar`)
          .send({ motivo: 'Teste de concorrência' }),
      ),
      comoGerente.post(`${API}/inventarios/${inv.body.id}/finalizar`),
    ];
    const respostas = await Promise.all(operacoes);
    // Só recusas de regra (saldo insuficiente) são aceitáveis; nunca erro interno.
    for (const r of respostas) {
      expect([200, 201, 422], JSON.stringify(r.body)).toContain(r.status);
      if (r.status === 422) expect(r.body.erro.codigo).toBe('ESTOQUE_INSUFICIENTE');
    }

    const conferencia = await comoGerente.get(`${API}/estoque/conferencia`);
    expect(conferencia.body.divergencias).toEqual([]);
    const { rows } = await amb.banco.execute<{ n: number }>(sql`
      select count(*)::int as n from movimentacoes
       where quantidade < 0 and saldo_apos < 0 and autorizado_por is null`);
    expect(rows[0]!.n).toBe(0);
    for (const x of ids) expect((await saldo(x)).quantidade).toBeGreaterThanOrEqual(0);
  });
});

describe('trava dos saldos, sem a numeração de documentos no meio', () => {
  /** Gerador pseudoaleatório com semente fixa: o teste é sempre o mesmo. */
  function sorteador(semente: number) {
    let x = semente;
    return (n: number) => {
      x = (x * 1103515245 + 12345) % 2147483648;
      return x % n;
    };
  }

  it('80 transações paralelas sobre os mesmos SKUs, em ordens aleatórias', async () => {
    const servico = amb.app.get(EstoqueService);
    const bancoApp = amb.app.get<Banco>(BANCO);
    const ctx: Contexto = {
      usuarioId: gerenteId,
      empresaId: empresa.empresaId,
      lojaId: empresa.lojaIds[0]!,
      papel: 'GERENTE',
      permissoes: new Set(permissoesDoPapel('GERENTE')),
      sessaoId: randomUUID(),
      ip: null,
    };
    const v = await novoProduto(['Preto', 'Branco', 'Azul', 'Rosa', 'Verde']);
    const ids = Object.values(v);
    await entrada(ids.map((x) => ({ variacaoId: x, quantidade: 10, custoUnitario: 1000 })));

    const sorteio = sorteador(42);
    const planos = Array.from({ length: 80 }, () => {
      const embaralhados = [...ids].sort(() => sorteio(3) - 1);
      return embaralhados.slice(0, 2 + sorteio(4)).map((variacaoId) => {
        const q = sorteio(9) - 5; // −5 … +3
        const quantidade = q >= 0 ? q + 1 : q;
        return {
          variacaoId,
          quantidade,
          custoUnitario: quantidade > 0 ? custoDeCentavos(900 + sorteio(300)) : null,
          efeitoCusto: quantidade > 0 ? ('MEDIA' as const) : ('NENHUM' as const),
        };
      });
    });
    const resultados = await Promise.allSettled(
      planos.map((itens) =>
        bancoApp.transaction(async (tx) => {
          await servico.movimentar(tx, ctx, {
            lojaId: ctx.lojaId!,
            tipo: 'AJUSTE',
            origemTipo: 'INVENTARIO',
            origemId: randomUUID(),
            itens,
          });
          // Segura as travas um pouco para forçar disputa.
          await tx.execute(sql`select pg_sleep(0.005)`);
        }),
      ),
    );

    const esperado = new Map(ids.map((x) => [x, 10]));
    let aceitas = 0;
    resultados.forEach((r, i) => {
      if (r.status === 'fulfilled') {
        aceitas++;
        for (const it of planos[i]!)
          esperado.set(it.variacaoId, esperado.get(it.variacaoId)! + it.quantidade);
      } else {
        // Impasse (40P01) ou conflito de serialização seria falha; só vale "estoque insuficiente".
        expect((r.reason as { codigo?: string }).codigo, String(r.reason)).toBe(
          'ESTOQUE_INSUFICIENTE',
        );
      }
    });
    expect(aceitas).toBeGreaterThan(10);
    expect(aceitas).toBeLessThan(80);
    for (const x of ids) {
      const s = await saldo(x);
      expect(s.quantidade).toBe(esperado.get(x));
      expect(s.quantidade).toBeGreaterThanOrEqual(0);
    }
    expect((await comoGerente.get(`${API}/estoque/conferencia`)).body.divergencias).toEqual([]);
  });
});
