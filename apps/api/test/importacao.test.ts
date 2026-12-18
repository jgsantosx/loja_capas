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
let comoGerente: Agente;
let comoVendedor: Agente;

interface LinhaResultado {
  linha: number;
  situacao: string;
  produto: string | null;
  sku: string | null;
  variacaoId: string | null;
  estoqueAtual: number | null;
  estoqueNovo: number | null;
  erros: string[];
}
interface Resultado {
  aplicada: boolean;
  resumo: Record<string, number>;
  linhas: LinhaResultado[];
  inventario: { id: string; numero: number } | null;
}

type Celula = string | number | undefined;
/** Monta linhas como a interface manda (a primeira linha de dados da planilha é a 2). */
const planilha = (...linhas: Record<string, Celula>[]) =>
  linhas.map((l, i) => ({ linha: i + 2, ...l }));

async function simular(linhas: Record<string, unknown>[], agente = comoGerente) {
  const r = await agente.post(`${API}/importacoes/simular`).send({ linhas });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body as Resultado;
}

async function importar(linhas: Record<string, unknown>[], arquivo = 'estoque.xlsx') {
  return comoGerente.post(`${API}/importacoes`).send({ arquivo, linhas });
}

const linha = (r: Resultado, n: number) => r.linhas.find((l) => l.linha === n)!;

async function saldo(variacaoId: string) {
  const r = await comoGerente.get(`${API}/estoque/variacoes/${variacaoId}`);
  return r.body.lojas[0] as { quantidade: number; custoMedio: number };
}

async function totalProdutos() {
  return (await comoGerente.get(`${API}/produtos`).query({ porPagina: 1 })).body.total as number;
}

const CARGA = planilha(
  // Capinha nova em grade: 2 aparelhos × 2 cores; um preço diferente; código de barras.
  {
    produto: 'Capinha Anti Impacto',
    categoria: 'capinhas',
    tipo: 'anti impacto',
    modelos: 'iPhone 13',
    cor: 'Preto',
    precoVenda: '49,90',
    custo: 18.5,
    quantidade: 10,
    codigoBarras: '7891234567895',
  },
  {
    produto: 'Capinha Anti Impacto',
    categoria: 'Capinhas',
    modelos: 'Apple iPhone 13',
    cor: 'azul',
    precoVenda: 49.9,
    custo: '18,50',
    quantidade: '4',
  },
  {
    produto: 'capinha anti impacto',
    categoria: 'Capinhas',
    modelos: 'iphone14',
    cor: 'Preto',
    precoVenda: 'R$ 59,90',
    quantidade: 0,
  },
  // Película: vários aparelhos na mesma linha, sem cor; SKU próprio.
  {
    produto: 'Película Vidro 3D',
    categoria: 'Películas',
    modelos: 'Galaxy A15; Galaxy S24 Ultra',
    sku: 'pel-3d-a15',
    precoVenda: '29,90',
    custo: '6',
    quantidade: 25,
  },
  // Cabo: conector no lugar do aparelho; sem quantidade (estoque não muda).
  {
    produto: 'Cabo Reforçado 1m',
    categoria: 'Cabos',
    modelos: 'USB-C',
    cor: 'Branco',
    complemento: '1 metro',
    precoVenda: '39,90',
  },
);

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
  // Com uma loja só, a sessão já começa nela.
  comoGerente = await amb.logar(gerente.email);
  comoVendedor = await amb.logar(vendedor.email);
});
afterAll(() => amb.fechar());

describe('importação de planilha (carga inicial)', () => {
  it('a simulação mostra o que seria feito e não grava nada', async () => {
    const antes = await totalProdutos();
    const r = await simular(CARGA);
    expect(r.aplicada).toBe(false);
    expect(r.resumo).toEqual({
      linhas: 5,
      produtosNovos: 3,
      variacoesNovas: 5,
      existentes: 0,
      comErro: 0,
      saldosAlterados: 3,
    });
    expect(linha(r, 2)).toMatchObject({
      situacao: 'PRODUTO_NOVO',
      sku: 'CAI-IP13-PRT',
      variacaoId: null,
      estoqueAtual: 0,
      estoqueNovo: 10,
      erros: [],
    });
    expect(linha(r, 5)).toMatchObject({ sku: 'PEL-3D-A15', estoqueNovo: 25 });
    expect(linha(r, 6)).toMatchObject({ estoqueAtual: null, estoqueNovo: null });
    expect(await totalProdutos()).toBe(antes);
    const inventarios = await comoGerente.get(`${API}/inventarios`);
    expect(inventarios.body.total).toBe(0);
  });

  it('importa: cadastra em grade, define saldos e custo médio por um inventário', async () => {
    const r = await importar(CARGA);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const resultado = r.body as Resultado;
    expect(resultado.aplicada).toBe(true);
    expect(resultado.inventario).toMatchObject({ numero: 1 });

    const capinha = linha(resultado, 2);
    const produto = (await comoGerente.get(`${API}/variacoes/${capinha.variacaoId}`)).body;
    expect(produto.produto.nome).toBe('Capinha Anti Impacto');
    const detalhe = (await comoGerente.get(`${API}/produtos/${produto.produto.id}`)).body;
    expect(detalhe).toMatchObject({
      categoria: { nome: 'Capinhas' },
      tipo: { nome: 'Anti Impacto' },
      precoVenda: 4990,
    });
    expect(
      detalhe.variacoes.map(
        (v: { sku: string; precoProprio: number | null; estoque: { quantidade: number } }) => [
          v.sku,
          v.precoProprio,
          v.estoque.quantidade,
        ],
      ),
    ).toEqual([
      ['CAI-IP13-AZL', null, 4],
      ['CAI-IP13-PRT', null, 10],
      ['CAI-IP14-PRT', 5990, 0],
    ]);
    expect(produto.codigosBarras).toEqual([
      expect.objectContaining({ codigo: '7891234567895', tipo: 'FABRICANTE' }),
    ]);
    expect(await saldo(capinha.variacaoId!)).toMatchObject({ quantidade: 10, custoMedio: 1850 });

    const pelicula = (await comoGerente.get(`${API}/variacoes/${linha(resultado, 5).variacaoId}`))
      .body;
    expect(
      pelicula.compatibilidades.map((c: { modelo: { nome: string } }) => c.modelo.nome).sort(),
    ).toEqual(['Galaxy A15', 'Galaxy S24 Ultra']);
    expect(await saldo(pelicula.id)).toMatchObject({ quantidade: 25, custoMedio: 600 });
    const cabo = (await comoGerente.get(`${API}/variacoes/${linha(resultado, 6).variacaoId}`)).body;
    expect(cabo).toMatchObject({ complemento: '1 metro', estoque: { quantidade: 0 } });
    expect(cabo.compatibilidades[0].conector.nome).toBe('USB-C');

    const inv = await comoGerente.get(`${API}/inventarios/${resultado.inventario!.id}`);
    expect(inv.body).toMatchObject({
      origem: 'IMPORTACAO',
      status: 'FINALIZADO',
      descricao: 'Importação de planilha (estoque.xlsx)',
      quantidadeItens: 3,
    });
    const extrato = await comoGerente.get(`${API}/estoque/variacoes/${pelicula.id}/movimentacoes`);
    expect(extrato.body.itens[0]).toMatchObject({
      tipo: 'AJUSTE',
      quantidade: 25,
      origem: { descricao: 'Carga inicial (planilha) · inventário 1' },
    });
  });

  it('reimportar a mesma planilha não muda nada; quantidade nova ajusta só aquele item', async () => {
    const antes = await totalProdutos();
    const mesma = await importar(CARGA);
    expect(mesma.status).toBe(201);
    expect(mesma.body.resumo).toMatchObject({
      existentes: 5,
      variacoesNovas: 0,
      saldosAlterados: 0,
    });
    expect(mesma.body.inventario).toBeNull();
    expect(await totalProdutos()).toBe(antes);

    const contagem = planilha(
      { sku: 'CAI-IP13-PRT', quantidade: 7 },
      { codigoBarras: '789 1234 567895', quantidade: 7 }, // o mesmo item, pelo código
    );
    const repetida = await simular(contagem);
    expect(linha(repetida, 3).erros).toEqual(['Repete o item da linha 2 (SKU CAI-IP13-PRT).']);

    const r = await importar(planilha({ sku: 'cai-ip13-prt', quantidade: 7 }));
    expect(r.status).toBe(201);
    expect(linha(r.body, 2)).toMatchObject({
      situacao: 'EXISTENTE',
      estoqueAtual: 10,
      estoqueNovo: 7,
    });
    expect((await saldo(linha(r.body, 2).variacaoId!)).quantidade).toBe(7);
  });

  it('variação nova de produto existente', async () => {
    const r = await importar(
      planilha({
        produto: 'Capinha Anti Impacto',
        categoria: 'Capinhas',
        modelos: 'iPhone 14',
        cor: 'Azul',
        quantidade: 3,
      }),
    );
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(linha(r.body, 2)).toMatchObject({ situacao: 'VARIACAO_NOVA', sku: 'CAI-IP14-AZL' });
    const v = (await comoGerente.get(`${API}/variacoes/${linha(r.body, 2).variacaoId}`)).body;
    // Sem preço na linha: usa o do produto.
    expect(v).toMatchObject({ precoVenda: 4990, precoProprio: null, estoque: { quantidade: 3 } });
  });

  it('aponta os erros por linha e, com erro, não grava nada', async () => {
    const antes = await totalProdutos();
    const linhas = planilha(
      {
        produto: 'Capinha Nova',
        categoria: 'Capinhas',
        modelos: 'iPhone 13',
        cor: 'Fúcsia',
        precoVenda: '10',
      },
      {
        produto: 'Capinha Nova',
        categoria: 'Capinhas',
        modelos: 'Tijolão 3000',
        cor: 'Preto',
        precoVenda: '10',
      },
      { produto: 'Fone X', categoria: 'Eletrônicos', precoVenda: '10' },
      { produto: 'Fone Y', categoria: 'Fones de Ouvido', precoVenda: 'dez reais', quantidade: -2 },
      // Regra do cadastro (capinha exige cor): vem do mesmo serviço da tela.
      { produto: 'Capinha Sem Cor', categoria: 'Capinhas', modelos: 'iPhone 13', precoVenda: '10' },
      {
        produto: 'Fone Z',
        categoria: 'Fones de Ouvido',
        cor: 'Preto',
        precoVenda: '10',
        quantidade: 2,
      },
      {
        produto: 'Fone Z',
        categoria: 'Fones de Ouvido',
        cor: 'Preto',
        precoVenda: '10',
        quantidade: 3,
      },
    );
    const r = await simular(linhas);
    expect(linha(r, 2).erros).toEqual(['Cor "Fúcsia" não cadastrada.']);
    expect(linha(r, 3).erros).toEqual(['Aparelho "Tijolão 3000" não encontrado.']);
    expect(linha(r, 4).erros).toEqual([
      'Categoria "Eletrônicos" não cadastrada. Confira o nome ou cadastre antes.',
    ]);
    expect(linha(r, 5).erros).toEqual([
      'Quantidade inválida: "-2". Use um número inteiro de 0 a 100.000.',
      'Preço de venda inválido: "dez reais". Use o formato 49,90.',
    ]);
    expect(linha(r, 6).erros).toEqual(['a categoria Capinhas exige a cor.']);
    expect(linha(r, 7)).toMatchObject({ situacao: 'PRODUTO_NOVO', erros: [] });
    expect(linha(r, 8).erros).toEqual([
      'Repete a linha 7: mesmo produto, cor, complemento e aparelhos.',
    ]);
    expect(r.resumo).toMatchObject({ comErro: 6, linhas: 7 });

    const aplicar = await importar(linhas);
    expect(aplicar.status).toBe(422);
    expect(aplicar.body.erro).toMatchObject({
      codigo: 'IMPORTACAO_COM_ERROS',
      detalhes: { aplicada: false, resumo: { comErro: 6 } },
    });
    expect(await totalProdutos()).toBe(antes);
  });

  it('só gerente/admin, e com limite de linhas', async () => {
    const r = await comoVendedor.post(`${API}/importacoes/simular`).send({ linhas: CARGA });
    expect(r.status).toBe(403);
    const vazia = await comoGerente.post(`${API}/importacoes/simular`).send({ linhas: [] });
    expect(vazia.status).toBe(400);
    const grande = await comoGerente
      .post(`${API}/importacoes/simular`)
      .send({ linhas: Array.from({ length: 5001 }, (_, i) => ({ linha: i + 2, sku: 'X' })) });
    expect(grande.status).toBe(400);
  });

  describe('outra empresa e importações ao mesmo tempo (A2, E)', () => {
    let comoOutra: Agente;
    let outraEmpresaId = '';

    beforeAll(async () => {
      const outra = await criarEmpresa(amb.banco, { nome: 'Outra Importadora' });
      outraEmpresaId = outra.empresaId;
      const gerente = await criarUsuario(amb.banco, {
        empresaId: outra.empresaId,
        papel: 'GERENTE',
        lojaIds: outra.lojaIds,
      });
      comoOutra = await amb.logar(gerente.email);
    });

    const importarComo = (agente: Agente, linhas: Record<string, unknown>[], arquivo: string) =>
      agente.post(`${API}/importacoes`).send({ arquivo, linhas });

    it('SKU e código de barras iguais aos de outra empresa: cria o item dela e não toca no daqui', async () => {
      const CODIGO = '7891000000011';
      const item = {
        produto: 'Capinha Isolada',
        categoria: 'Capinhas',
        modelos: 'iPhone 13',
        cor: 'Preto',
        sku: 'ISO-0001',
        codigoBarras: CODIGO,
        precoVenda: '49,90',
        custo: '20',
        quantidade: 5,
      };
      const daqui = await importar(planilha(item));
      expect(daqui.status, JSON.stringify(daqui.body)).toBe(201);
      const idDaqui = linha(daqui.body, 2).variacaoId!;
      const fotografia = async () => ({
        variacao: (await comoGerente.get(`${API}/variacoes/${idDaqui}`)).body,
        estoque: (await comoGerente.get(`${API}/estoque/variacoes/${idDaqui}`)).body,
        extrato: (await comoGerente.get(`${API}/estoque/variacoes/${idDaqui}/movimentacoes`)).body,
      });
      const antes = await fotografia();
      expect(antes.variacao).toMatchObject({ sku: 'ISO-0001', estoque: { quantidade: 5 } });

      // Na outra empresa, o SKU ou o código sozinhos não acham o item daqui.
      const soChaves = await simular(
        planilha({ sku: 'ISO-0001', quantidade: 9 }, { codigoBarras: CODIGO, quantidade: 9 }),
        comoOutra,
      );
      for (const n of [2, 3]) {
        expect(linha(soChaves, n)).toMatchObject({
          situacao: 'ERRO',
          produto: null,
          sku: null,
          variacaoId: null,
          estoqueAtual: 0,
        });
        expect(linha(soChaves, n).erros).toContain('Informe o nome do produto.');
      }

      // Com os dados do produto, ela cadastra o seu, com o mesmo SKU e o mesmo código.
      const dela = await importarComo(
        comoOutra,
        planilha({ ...item, precoVenda: '59,90', custo: '30', quantidade: 7 }),
        'outra.xlsx',
      );
      expect(dela.status, JSON.stringify(dela.body)).toBe(201);
      const idDela = linha(dela.body, 2).variacaoId!;
      expect(linha(dela.body, 2)).toMatchObject({ situacao: 'PRODUTO_NOVO', sku: 'ISO-0001' });
      expect(idDela).not.toBe(idDaqui);
      const detalheDela = (await comoOutra.get(`${API}/variacoes/${idDela}`)).body;
      expect(detalheDela).toMatchObject({
        sku: 'ISO-0001',
        precoVenda: 5990,
        estoque: { quantidade: 7 },
        codigosBarras: [expect.objectContaining({ codigo: CODIGO })],
      });

      // Recontagem pela chave, lá: acha o item dela (pelo SKU e pelo código), nunca o daqui.
      const porSku = await importarComo(
        comoOutra,
        planilha({ sku: 'ISO-0001', quantidade: 9 }),
        'outra-sku.xlsx',
      );
      expect(linha(porSku.body, 2)).toMatchObject({
        situacao: 'EXISTENTE',
        variacaoId: idDela,
        estoqueAtual: 7,
        estoqueNovo: 9,
      });
      const porCodigo = await importarComo(
        comoOutra,
        planilha({ codigoBarras: CODIGO, quantidade: 4 }),
        'outra-codigo.xlsx',
      );
      expect(linha(porCodigo.body, 2)).toMatchObject({ situacao: 'EXISTENTE', variacaoId: idDela });
      expect((await comoOutra.get(`${API}/variacoes/${idDela}`)).body.estoque.quantidade).toBe(4);

      // O item daqui não mudou em nada, e cada empresa só enxerga o seu.
      expect(await fotografia()).toEqual(antes);
      expect((await comoOutra.get(`${API}/variacoes/${idDaqui}`)).status).toBe(404);
      expect((await comoGerente.get(`${API}/variacoes/${idDela}`)).status).toBe(404);
    });

    it('duas importações da mesma planilha ao mesmo tempo não duplicam nada; a outra empresa importa a sua em paralelo', async () => {
      const nome = 'Capinha Paralela';
      const linhas = planilha(
        {
          produto: nome,
          categoria: 'Capinhas',
          modelos: 'iPhone 13',
          cor: 'Preto',
          precoVenda: '39,90',
          custo: '10',
          quantidade: 6,
        },
        {
          produto: nome,
          categoria: 'Capinhas',
          modelos: 'iPhone 13',
          cor: 'Azul',
          precoVenda: '39,90',
          custo: '10',
          quantidade: 4,
        },
      );
      const respostas = await Promise.all([
        importar(linhas, 'paralela-1.xlsx'),
        importar(linhas, 'paralela-2.xlsx'),
        importarComo(comoOutra, linhas, 'paralela-outra.xlsx'),
      ]);
      const [a1, a2, b] = respostas;
      const resumo = respostas
        .map((r) => `${r.status} ${JSON.stringify(r.body.erro?.codigo ?? r.body.resumo)}`)
        .join(' | ');

      // A outra empresa não disputa nada com esta.
      expect(b!.status, resumo).toBe(201);
      expect(b!.body.resumo, resumo).toMatchObject({ produtosNovos: 1, variacoesNovas: 2 });

      // Aqui, uma grava; a outra é recusada sem gravar nada ou, se chegou depois, acha tudo pronto.
      const daqui = [a1!, a2!];
      const gravou = daqui.filter((r) => r.status === 201 && r.body.resumo.variacoesNovas === 2);
      expect(gravou, resumo).toHaveLength(1);
      const segunda = daqui.find((r) => r !== gravou[0])!;
      if (segunda.status === 201) {
        expect(segunda.body.resumo, resumo).toMatchObject({
          variacoesNovas: 0,
          saldosAlterados: 0,
        });
        expect(segunda.body.inventario, resumo).toBeNull();
      } else {
        expect(segunda.status, resumo).toBe(409);
        expect(segunda.body.erro.codigo, resumo).toBe('DUPLICIDADE');
      }

      // Um produto e dois SKUs por empresa, com os saldos da planilha; nada a mais.
      const { rows } = await amb.banco.execute<{
        empresa_id: string;
        produtos: number;
        variacoes: number;
        unidades: number;
        inventarios: number;
      }>(sql`
        select p.empresa_id,
               count(distinct p.id)::int as produtos,
               count(distinct v.id)::int as variacoes,
               coalesce(sum(e.quantidade), 0)::int as unidades,
               (select count(*)::int from inventarios i
                 where i.empresa_id = p.empresa_id and i.descricao like '%(paralela-%') as inventarios
          from produtos p
          join variacoes v on v.produto_id = p.id
          left join estoques e on e.variacao_id = v.id
         where p.nome = ${nome}
         group by p.empresa_id`);
      expect(
        rows.find((r) => r.empresa_id === empresa.empresaId),
        resumo,
      ).toMatchObject({
        produtos: 1,
        variacoes: 2,
        unidades: 10,
        inventarios: 1,
      });
      expect(
        rows.find((r) => r.empresa_id === outraEmpresaId),
        resumo,
      ).toMatchObject({
        produtos: 1,
        variacoes: 2,
        unidades: 10,
        inventarios: 1,
      });
      expect((await comoGerente.get(`${API}/estoque/conferencia`)).body.divergencias).toEqual([]);
    });
  });

  it('5.000 linhas dentro do limite de tempo e de tamanho', async () => {
    const cores = ['Preto', 'Branco', 'Azul', 'Rosa', 'Verde'];
    const modelos = ['iPhone 13', 'iPhone 14', 'iPhone 15', 'Galaxy A15', 'Galaxy S24 Ultra'];
    const linhas = planilha(
      ...Array.from({ length: 5000 }, (_, i) => ({
        produto: `Capinha Lote ${Math.floor(i / 25)}`,
        categoria: 'Capinhas',
        modelos: modelos[i % 5],
        cor: cores[Math.floor(i / 5) % 5],
        precoVenda: '39,90',
        custo: '12,00',
        quantidade: i % 7,
      })),
    );
    const inicio = Date.now();
    const r = await simular(linhas);
    expect(r.resumo).toMatchObject({ comErro: 0, produtosNovos: 200, variacoesNovas: 5000 });
    expect(Date.now() - inicio).toBeLessThan(60_000);
  }, 120_000);
});
