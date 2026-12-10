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

/** Ids dos cadastros usados nos testes, pelo nome. */
const id = {
  categoria: {} as Record<string, string>,
  tipo: {} as Record<string, string>,
  cor: {} as Record<string, string>,
  modelo: {} as Record<string, string>,
  marcaAparelho: {} as Record<string, string>,
  conector: {} as Record<string, string>,
  fornecedor: '',
};

interface Item {
  id: string;
  sku: string;
  precoVenda: number;
  precoProprio: number | null;
  ativo: boolean;
  cor: { nome: string } | null;
  compatibilidades: {
    tipo: string;
    modelo: { nome: string } | null;
    conector: { nome: string } | null;
  }[];
  codigosBarras: { codigo: string; tipo: string }[];
  produto: { nome: string };
}

const MODELOS = [
  'iPhone 12',
  'iPhone 13',
  'iPhone 14',
  'iPhone 15',
  'iPhone 15 Pro Max',
  'Galaxy S24 Ultra',
  'Galaxy A15',
];

async function catalogo(consulta: Record<string, unknown>, agente = comoVendedor) {
  const r = await agente.get(`${API}/variacoes`).query({ porPagina: 100, ...consulta });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body as { itens: Item[]; total: number };
}
const skus = (r: { itens: Item[] }) => r.itens.map((i) => i.sku).sort();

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

  for (const c of (await comoGerente.get(`${API}/categorias`)).body) {
    id.categoria[c.nome] = c.id;
    for (const t of c.tipos) id.tipo[`${c.nome}/${t.nome}`] = t.id;
  }
  for (const c of (await comoGerente.get(`${API}/cores`)).body) id.cor[c.nome] = c.id;
  for (const c of (await comoGerente.get(`${API}/aparelhos/conectores`)).body) {
    id.conector[c.nome] = c.id;
  }
  for (const m of (await comoGerente.get(`${API}/aparelhos/marcas`)).body) {
    id.marcaAparelho[m.nome] = m.id;
  }
  for (const nome of MODELOS) {
    const r = await comoGerente.get(`${API}/aparelhos/modelos`).query({ busca: nome });
    id.modelo[nome] = r.body.itens.find((m: { nome: string }) => m.nome === nome).id;
  }
  id.fornecedor = (
    await comoGerente
      .post(`${API}/fornecedores`)
      .send({ razaoSocial: 'Importadora Capas Ltda', nomeFantasia: 'Capas Import' })
  ).body.id;
});
afterAll(() => amb.fechar());

const modelo = (nome: string) => ({ modeloAparelhoId: id.modelo[nome]! });

describe('cadastro de produto com grade', () => {
  it('cria capinha com variações por modelo × cor, SKU sugerido e fornecedor principal', async () => {
    const grade = ['iPhone 13', 'iPhone 14', 'iPhone 15 Pro Max'].flatMap((m) =>
      ['Preto', 'Azul'].map((cor) => ({ corId: id.cor[cor], compatibilidades: [modelo(m)] })),
    );
    grade[0] = { ...grade[0]!, codigosBarras: ['789 1234 567895'] } as (typeof grade)[number];
    grade[1] = { ...grade[1]!, gerarCodigoInterno: true } as (typeof grade)[number];
    grade[5] = { ...grade[5]!, precoVenda: 5990 } as (typeof grade)[number];

    const r = await comoGerente.post(`${API}/produtos`).send({
      nome: 'Capinha Anti Impacto',
      categoriaId: id.categoria['Capinhas'],
      tipoId: id.tipo['Capinhas/Anti Impacto'],
      precoVenda: 4990,
      fornecedores: [{ fornecedorId: id.fornecedor, codigoFornecedor: 'AI-001' }],
      variacoes: grade,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({
      nome: 'Capinha Anti Impacto',
      categoria: { nome: 'Capinhas', exigeCompatibilidade: true, usaCor: true },
      tipo: { nome: 'Anti Impacto' },
      fornecedores: [
        { fornecedor: { nome: 'Capas Import' }, principal: true, codigoFornecedor: 'AI-001' },
      ],
    });
    expect(r.body.variacoes.map((v: Item) => v.sku)).toEqual([
      'CAI-IP13-AZL',
      'CAI-IP13-PRT',
      'CAI-IP14-AZL',
      'CAI-IP14-PRT',
      'CAI-IP15PM-AZL',
      'CAI-IP15PM-PRT',
    ]);
    const porSku = new Map<string, Item>(r.body.variacoes.map((v: Item) => [v.sku, v]));
    expect(porSku.get('CAI-IP13-PRT')!.codigosBarras).toEqual([
      expect.objectContaining({ codigo: '7891234567895', tipo: 'FABRICANTE' }),
    ]);
    expect(porSku.get('CAI-IP13-AZL')!.codigosBarras[0]).toMatchObject({ tipo: 'INTERNO' });
    expect(porSku.get('CAI-IP13-AZL')!.codigosBarras[0]!.codigo).toMatch(/^20\d{11}$/);
    expect(porSku.get('CAI-IP15PM-AZL')).toMatchObject({ precoVenda: 5990, precoProprio: 5990 });
    expect(porSku.get('CAI-IP14-PRT')).toMatchObject({ precoVenda: 4990, precoProprio: null });
  });

  it('película: sem cor, um SKU por modelo', async () => {
    const r = await comoGerente.post(`${API}/produtos`).send({
      nome: 'Película 3D',
      categoriaId: id.categoria['Películas'],
      tipoId: id.tipo['Películas/Vidro 3D'],
      precoVenda: 2500,
      variacoes: [
        { compatibilidades: [modelo('Galaxy S24 Ultra')] },
        { compatibilidades: [modelo('Galaxy A15')] },
        { compatibilidades: [modelo('iPhone 13')] },
      ],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.variacoes.map((v: Item) => v.sku).sort()).toEqual([
      'P3D-GAA15',
      'P3D-GAS24U',
      'P3D-IP13',
    ]);
  });

  it('cabo: compatível pelo conector, com complemento', async () => {
    const r = await comoGerente.post(`${API}/produtos`).send({
      nome: 'Cabo USB-C',
      categoriaId: id.categoria['Cabos'],
      precoVenda: 2990,
      variacoes: [
        {
          corId: id.cor['Branco'],
          complemento: '1 m',
          compatibilidades: [{ conectorId: id.conector['USB-C'] }],
        },
        {
          corId: id.cor['Branco'],
          complemento: '2 m',
          precoVenda: 3990,
          compatibilidades: [{ conectorId: id.conector['USB-C'] }],
        },
      ],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.variacoes.map((v: Item) => v.sku)).toEqual([
      'CUC-USBC-BRN-1M',
      'CUC-USBC-BRN-2M',
    ]);
    expect(r.body.variacoes[0].compatibilidades).toEqual([
      {
        tipo: 'CONECTOR',
        conector: { id: id.conector['USB-C'], nome: 'USB-C' },
        modelo: null,
        marca: null,
      },
    ]);
  });

  it('aplica as regras da categoria', async () => {
    const base = {
      nome: 'Capinha Teste',
      categoriaId: id.categoria['Capinhas'],
      precoVenda: 1000,
    };
    const casos: [Record<string, unknown>, number, string][] = [
      [{ variacoes: [{ compatibilidades: [modelo('iPhone 13')] }] }, 422, 'COR_OBRIGATORIA'],
      [{ variacoes: [{ corId: id.cor['Preto'] }] }, 422, 'COMPATIBILIDADE_OBRIGATORIA'],
      [{ categoriaId: id.tipo['Capinhas/Anti Impacto'] }, 422, 'CATEGORIA_INVALIDA'],
      [{ tipoId: id.tipo['Películas/Vidro 3D'] }, 422, 'TIPO_INVALIDO'],
      [
        {
          categoriaId: id.categoria['Películas'],
          variacoes: [{ corId: id.cor['Preto'], compatibilidades: [modelo('iPhone 13')] }],
        },
        422,
        'COR_NAO_SE_APLICA',
      ],
      [
        {
          variacoes: [
            { corId: id.cor['Preto'], compatibilidades: [modelo('iPhone 13')] },
            { corId: id.cor['Preto'], compatibilidades: [modelo('iPhone 13')] },
          ],
        },
        409,
        'VARIACAO_REPETIDA',
      ],
      [
        {
          variacoes: [
            { sku: 'CAI-IP13-PRT', corId: id.cor['Rosa'], compatibilidades: [modelo('iPhone 13')] },
          ],
        },
        409,
        'SKU_EM_USO',
      ],
    ];
    for (const [extra, status, codigo] of casos) {
      const r = await comoGerente.post(`${API}/produtos`).send({ ...base, ...extra });
      expect(r.status, codigo).toBe(status);
      expect(r.body.erro.codigo).toBe(codigo);
    }
    // Nada foi gravado pelos casos que falharam (tudo ou nada).
    const lista = await comoGerente.get(`${API}/produtos`).query({ busca: 'capinha teste' });
    expect(lista.body.total).toBe(0);
  });

  it('código de barras: pode repetir no mesmo produto, nunca em outro', async () => {
    const outro = await comoGerente.post(`${API}/produtos`).send({
      nome: 'Capinha Silicone',
      categoriaId: id.categoria['Capinhas'],
      precoVenda: 3500,
      variacoes: [
        {
          corId: id.cor['Rosa'],
          compatibilidades: [modelo('iPhone 13')],
          codigosBarras: ['7891234567895'],
        },
      ],
    });
    expect(outro.status).toBe(409);
    expect(outro.body.erro.codigo).toBe('CODIGO_EM_OUTRO_PRODUTO');
    expect(outro.body.erro.mensagem).toContain('Capinha Anti Impacto');

    const capinha = (await catalogo({ busca: 'CAI-IP14-PRT' })).itens[0]!;
    const r = await comoGerente
      .patch(`${API}/variacoes/${capinha.id}`)
      .send({ codigosBarras: ['7891234567895'] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.codigosBarras.map((c: { codigo: string }) => c.codigo)).toEqual([
      '7891234567895',
    ]);
  });
});

describe('busca de catálogo (exemplos do escopo)', () => {
  it('"capinhas para iPhone 13": por filtro e por texto, com cores e preços', async () => {
    const porFiltro = await catalogo({
      categoriaId: id.categoria['Capinhas'],
      modeloAparelhoId: id.modelo['iPhone 13'],
    });
    expect(skus(porFiltro)).toEqual(['CAI-IP13-AZL', 'CAI-IP13-PRT']);
    expect(porFiltro.itens.map((i) => [i.cor?.nome, i.precoVenda])).toEqual([
      ['Azul', 4990],
      ['Preto', 4990],
    ]);

    const porTexto = await catalogo({ busca: 'capinha iphone 13' });
    expect(skus(porTexto)).toEqual(['CAI-IP13-AZL', 'CAI-IP13-PRT']);
    expect(skus(await catalogo({ busca: 'capinhas iphone13' }))).toEqual(skus(porTexto));
  });

  it('"películas para aparelhos Samsung": por filtro e por texto', async () => {
    const porFiltro = await catalogo({
      categoriaId: id.categoria['Películas'],
      marcaAparelhoId: id.marcaAparelho['Samsung'],
    });
    expect(skus(porFiltro)).toEqual(['P3D-GAA15', 'P3D-GAS24U']);
    expect(skus(await catalogo({ busca: 'película samsung' }))).toEqual(skus(porFiltro));
    expect(skus(await catalogo({ busca: 'pelicula s24u' }))).toEqual(['P3D-GAS24U']);
  });

  it('cabo USB-C aparece para o iPhone 15 (pelo conector), não para o iPhone 14', async () => {
    const iphone15 = await catalogo({ modeloAparelhoId: id.modelo['iPhone 15'] });
    expect(skus(iphone15)).toEqual(['CUC-USBC-BRN-1M', 'CUC-USBC-BRN-2M']);
    const iphone14 = await catalogo({ modeloAparelhoId: id.modelo['iPhone 14'] });
    expect(skus(iphone14)).toEqual(['CAI-IP14-AZL', 'CAI-IP14-PRT']);
    expect(skus(await catalogo({ busca: 'cabo iphone 15' }))).toEqual(skus(iphone15));
    expect(skus(await catalogo({ busca: 'cabo usb-c' }))).toEqual(skus(iphone15));
    expect((await catalogo({ busca: 'cabo samsung' })).total).toBe(2);
  });

  it('cada palavra do aparelho precisa casar com o MESMO modelo', async () => {
    // Serve no iPhone 12 e no Galaxy A15: não é capinha "iphone 15".
    const [produto] = (await comoGerente.get(`${API}/produtos`).query({ busca: 'anti impacto' }))
      .body.itens;
    const r = await comoGerente.post(`${API}/produtos/${produto.id}/variacoes`).send({
      variacoes: [
        { corId: id.cor['Verde'], compatibilidades: [modelo('iPhone 12'), modelo('Galaxy A15')] },
      ],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const iphone15 = await catalogo({ busca: 'capinha iphone 15' });
    expect(skus(iphone15)).toEqual(['CAI-IP15PM-AZL', 'CAI-IP15PM-PRT']);
    expect(skus(await catalogo({ busca: 'capinha iphone 12' }))).toEqual(['CAI-IP12-VRD']);
  });

  it('acha por SKU, código de barras e filtros de cor, fornecedor e ativo', async () => {
    const porCodigo = await catalogo({ busca: '7891234567895' });
    expect(skus(porCodigo)).toEqual(['CAI-IP13-PRT', 'CAI-IP14-PRT']);
    expect(skus(await catalogo({ busca: 'cai-ip15pm-prt' }))).toEqual(['CAI-IP15PM-PRT']);
    expect((await catalogo({ corId: id.cor['Azul'] })).total).toBe(3);
    expect((await catalogo({ fornecedorId: id.fornecedor })).total).toBe(7);
    expect((await catalogo({ busca: 'xyz inexistente' })).total).toBe(0);
  });
});

describe('alterações', () => {
  it('variação: preço próprio, volta a seguir o produto, inativa e audita', async () => {
    const item = (await catalogo({ busca: 'CAI-IP14-AZL' })).itens[0]!;
    const comPreco = await comoGerente
      .patch(`${API}/variacoes/${item.id}`)
      .send({ precoVenda: 4500 });
    expect(comPreco.body).toMatchObject({ precoVenda: 4500, precoProprio: 4500 });
    const semPreco = await comoGerente
      .patch(`${API}/variacoes/${item.id}`)
      .send({ precoVenda: null, ativo: false });
    expect(semPreco.body).toMatchObject({ precoVenda: 4990, precoProprio: null, ativo: false });

    expect(skus(await catalogo({ busca: 'CAI-IP14', ativo: 'true' }))).toEqual(['CAI-IP14-PRT']);
    const registros = await amb.banco
      .select()
      .from(auditoria)
      .where(and(eq(auditoria.entidade, 'variacao'), eq(auditoria.entidadeId, item.id)));
    expect(registros.map((r) => r.acao)).toEqual(['CRIAR', 'ATUALIZAR', 'ATUALIZAR']);
    expect(registros[2]!.depois).toEqual({ precoVenda: null, ativo: false });
  });

  it('não reativa variação que repete outra ativa', async () => {
    const inativa = (await catalogo({ busca: 'CAI-IP14-AZL' })).itens[0]!;
    // Cria outra ativa com a mesma combinação; reativar a antiga deve falhar.
    const produtoId = (await comoGerente.get(`${API}/variacoes/${inativa.id}`)).body.produto.id;
    await comoGerente
      .post(`${API}/produtos/${produtoId}/variacoes`)
      .send({ variacoes: [{ corId: id.cor['Azul'], compatibilidades: [modelo('iPhone 14')] }] })
      .expect(201);
    const r = await comoGerente.patch(`${API}/variacoes/${inativa.id}`).send({ ativo: true });
    expect(r.status).toBe(409);
    expect(r.body.erro.codigo).toBe('VARIACAO_REPETIDA');
  });

  it('troca de aparelhos e códigos; código interno é mantido e gerado uma vez só', async () => {
    const item = (await catalogo({ busca: 'CAI-IP13-AZL' })).itens[0]!;
    const interno = item.codigosBarras[0]!.codigo;
    const r = await comoGerente.patch(`${API}/variacoes/${item.id}`).send({
      compatibilidades: [modelo('iPhone 13'), modelo('iPhone 14')],
      codigosBarras: [interno, '1234567890128'],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(
      r.body.compatibilidades.map((c: Item['compatibilidades'][number]) => c.modelo!.nome),
    ).toEqual(['iPhone 13', 'iPhone 14']);
    // Códigos do fabricante primeiro; o interno foi mantido como INTERNO.
    expect(r.body.codigosBarras).toEqual([
      expect.objectContaining({ codigo: '1234567890128', tipo: 'FABRICANTE' }),
      expect.objectContaining({ codigo: interno, tipo: 'INTERNO' }),
    ]);
    const deNovo = await comoGerente.post(`${API}/variacoes/${item.id}/codigo-interno`);
    expect(deNovo.body.codigosBarras).toHaveLength(2);

    const semInterno = (await catalogo({ busca: 'CAI-IP14-PRT' })).itens[0]!;
    const gerado = await comoGerente.post(`${API}/variacoes/${semInterno.id}/codigo-interno`);
    expect(gerado.status).toBe(201);
    expect(gerado.body.codigosBarras.map((c: { tipo: string }) => c.tipo)).toEqual([
      'FABRICANTE',
      'INTERNO',
    ]);
  });

  it('produto: preço padrão vale para quem não tem preço próprio; categoria só troca se couber', async () => {
    const [produto] = (await comoGerente.get(`${API}/produtos`).query({ busca: 'anti impacto' }))
      .body.itens;
    const r = await comoGerente.patch(`${API}/produtos/${produto.id}`).send({ precoVenda: 5490 });
    expect(r.status).toBe(200);
    const precos = new Map(r.body.variacoes.map((v: Item) => [v.sku, v.precoVenda]));
    expect(precos.get('CAI-IP13-PRT')).toBe(5490);
    expect(precos.get('CAI-IP15PM-AZL')).toBe(5990);

    const troca = await comoGerente
      .patch(`${API}/produtos/${produto.id}`)
      .send({ categoriaId: id.categoria['Películas'] });
    expect(troca.status).toBe(422);
    expect(troca.body.erro.codigo).toBe('VARIACOES_FORA_DA_CATEGORIA');

    // O cabo tem cor e compatibilidade (pelo conector): cabe numa categoria que exige as duas.
    const [cabo] = (await comoGerente.get(`${API}/produtos`).query({ busca: 'cabo usb-c' })).body
      .itens;
    const paraCapinhas = await comoGerente
      .patch(`${API}/produtos/${cabo.id}`)
      .send({ categoriaId: id.categoria['Capinhas'] });
    expect(paraCapinhas.status, JSON.stringify(paraCapinhas.body)).toBe(200);
    await comoGerente
      .patch(`${API}/produtos/${cabo.id}`)
      .send({ categoriaId: id.categoria['Cabos'] })
      .expect(200);

    const registro = await amb.banco
      .select()
      .from(auditoria)
      .where(
        and(
          eq(auditoria.entidade, 'produto'),
          eq(auditoria.entidadeId, produto.id),
          eq(auditoria.acao, 'ATUALIZAR'),
        ),
      );
    expect(registro[0]!.antes).toEqual({ precoVenda: 4990 });
  });

  it('lista de produtos: resumo, faixa de preço e produtos do fornecedor', async () => {
    const lista = await comoVendedor.get(`${API}/produtos`).query({ fornecedorId: id.fornecedor });
    expect(lista.body.total).toBe(1);
    expect(lista.body.itens[0]).toMatchObject({
      nome: 'Capinha Anti Impacto',
      fornecedorPrincipal: { id: id.fornecedor, nome: 'Capas Import' },
      precoMinimo: 5490,
      precoMaximo: 5990,
    });
    expect(lista.body.itens[0].variacoes.ativas).toBe(lista.body.itens[0].variacoes.total - 1);

    const porSku = await comoVendedor.get(`${API}/produtos`).query({ busca: 'P3D-GA' });
    expect(porSku.body.itens.map((p: { nome: string }) => p.nome)).toEqual(['Película 3D']);
    const porCategoria = await comoVendedor
      .get(`${API}/produtos`)
      .query({ categoriaId: id.categoria['Cabos'] });
    expect(porCategoria.body.itens.map((p: { nome: string }) => p.nome)).toEqual(['Cabo USB-C']);
  });

  it('isola empresas e exige permissão para alterar', async () => {
    const item = (await catalogo({ busca: 'CAI-IP13-PRT' })).itens[0]!;
    expect((await comoOutraEmpresa.get(`${API}/variacoes/${item.id}`)).status).toBe(404);
    expect((await comoOutraEmpresa.get(`${API}/variacoes`)).body.total).toBe(0);
    expect(
      (await comoOutraEmpresa.patch(`${API}/variacoes/${item.id}`).send({ ativo: false })).status,
    ).toBe(404);
    // Outra empresa não usa cor/fornecedor desta.
    const r = await comoOutraEmpresa.post(`${API}/produtos`).send({
      nome: 'Intrusa',
      categoriaId: id.categoria['Capinhas'],
      precoVenda: 100,
    });
    expect(r.body.erro.codigo).toBe('CATEGORIA_INVALIDA');

    expect(
      (await comoVendedor.patch(`${API}/variacoes/${item.id}`).send({ precoVenda: 1 })).status,
    ).toBe(403);
    expect(
      (
        await comoVendedor
          .post(`${API}/produtos`)
          .send({ nome: 'X1', categoriaId: id.categoria['Cabos'], precoVenda: 1 })
      ).status,
    ).toBe(403);
  });
});
