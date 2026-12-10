import { describe, expect, it } from 'vitest';
import { formatarPreco, lerPreco } from './precos.js';
import {
  atualizarProdutoSchema,
  codigoBarrasSchema,
  criarProdutoSchema,
  ncmSchema,
  skuSchema,
} from './produtos.js';
import {
  codigoInterno,
  digitoVerificadorGtin,
  gerarGrade,
  siglaCor,
  siglaModelo,
  siglaProduto,
  skuLivre,
  sugerirSku,
} from './sku.js';

const ID = '01a25774-ddcb-71c7-955f-fb10c3b86550';

describe('preços', () => {
  it('formata centavos em reais', () => {
    expect(formatarPreco(4990).replace(/\s/g, ' ')).toBe('R$ 49,90');
    expect(formatarPreco(123456).replace(/\s/g, ' ')).toBe('R$ 1.234,56');
  });

  it('lê o que o usuário digita', () => {
    expect(lerPreco('49,90')).toBe(4990);
    expect(lerPreco('49.9')).toBe(4990);
    expect(lerPreco('R$ 1.234,56')).toBe(123456);
    expect(lerPreco('1.234')).toBe(123400);
    expect(lerPreco('35')).toBe(3500);
    expect(lerPreco('0,5')).toBe(50);
    expect(lerPreco('')).toBeNull();
    expect(lerPreco('abc')).toBeNull();
    expect(lerPreco('-5')).toBeNull();
    expect(lerPreco('10000000')).toBeNull();
  });
});

describe('siglas e SKU', () => {
  it('siglas de produto, modelo e cor', () => {
    expect(siglaProduto('Capinha Anti Impacto')).toBe('CAI');
    expect(siglaProduto('Película 3D')).toBe('P3D');
    expect(siglaProduto('Carregador')).toBe('CAR');
    expect(siglaProduto('Capa de Silicone para iPhone')).toBe('CSI');
    expect(siglaModelo('iPhone 15 Pro Max')).toBe('IP15PM');
    expect(siglaModelo('Galaxy S24 Ultra')).toBe('GAS24U');
    expect(siglaModelo('Galaxy S24+')).toBe('GAS24P');
    expect(siglaModelo('Redmi Note 13 Pro+')).toBe('REN13PP');
    expect(siglaCor('Preto')).toBe('PRT');
    expect(siglaCor('Branco')).toBe('BRN');
    expect(siglaCor('Rosa')).toBe('ROS');
    expect(siglaCor('Azul Marinho')).toBe('AZLM');
    expect(siglaCor('Lilás')).toBe('LLS');
  });

  it('sugere SKU pelas partes', () => {
    expect(
      sugerirSku({ produto: 'Capinha Anti Impacto', modelos: ['iPhone 15 Pro Max'], cor: 'Preto' }),
    ).toBe('CAI-IP15PM-PRT');
    expect(sugerirSku({ produto: 'Película 3D', modelos: ['Galaxy S24 Ultra'] })).toBe(
      'P3D-GAS24U',
    );
    expect(
      sugerirSku({ produto: 'Cabo USB-C', conector: 'USB-C', cor: 'Branco', complemento: '1 m' }),
    ).toBe('CUC-USBC-BRN-1M');
    expect(skuSchema.safeParse(sugerirSku({ produto: '!!!' })).success).toBe(true);
  });

  it('evita SKU repetido com sufixo', () => {
    expect(skuLivre('CAI-IP13-PRT', new Set())).toBe('CAI-IP13-PRT');
    expect(skuLivre('CAI-IP13-PRT', new Set(['CAI-IP13-PRT', 'CAI-IP13-PRT-2']))).toBe(
      'CAI-IP13-PRT-3',
    );
    const longo = 'X'.repeat(40);
    expect(skuLivre(longo, new Set([longo]))).toHaveLength(40);
  });

  it('grade combina grupos de compatibilidade e cores', () => {
    expect(gerarGrade([['a'], ['b', 'c']], ['preto', 'azul'])).toEqual([
      { compatibilidades: ['a'], cor: 'preto' },
      { compatibilidades: ['a'], cor: 'azul' },
      { compatibilidades: ['b', 'c'], cor: 'preto' },
      { compatibilidades: ['b', 'c'], cor: 'azul' },
    ]);
    expect(gerarGrade([], ['preto'])).toEqual([{ compatibilidades: [], cor: 'preto' }]);
    expect(gerarGrade([['a']], [])).toEqual([{ compatibilidades: ['a'], cor: null }]);
  });
});

describe('códigos de barras', () => {
  it('calcula o dígito verificador GTIN', () => {
    expect(digitoVerificadorGtin('789100031550')).toBe(7); // 7891000315507
    expect(digitoVerificadorGtin('9638507')).toBe(4); // EAN-8 96385074
  });

  it('gera código interno EAN-13 na faixa 20', () => {
    const codigo = codigoInterno(42);
    expect(codigo).toMatch(/^20\d{11}$/);
    expect(codigo.slice(0, 12)).toBe('200000000042');
    expect(Number(codigo[12])).toBe(digitoVerificadorGtin(codigo.slice(0, 12)));
  });

  it('normaliza código digitado', () => {
    expect(codigoBarrasSchema.parse(' 789 1000 315507 ')).toBe('7891000315507');
    expect(codigoBarrasSchema.safeParse('12').success).toBe(false);
  });
});

describe('schemas de produto', () => {
  it('aplica padrões e normaliza', () => {
    const p = criarProdutoSchema.parse({
      nome: ' Capinha Anti Impacto ',
      categoriaId: ID,
      precoVenda: 4990,
      ncm: '3926.90.90',
      variacoes: [{ sku: 'cai-ip13-prt', compatibilidades: [{ modeloAparelhoId: ID }] }],
    });
    expect(p).toMatchObject({
      nome: 'Capinha Anti Impacto',
      tipoId: null,
      marcaId: null,
      ncm: '39269090',
      fornecedores: [],
    });
    expect(p.variacoes[0]).toMatchObject({
      sku: 'CAI-IP13-PRT',
      corId: null,
      precoVenda: null,
      codigosBarras: [],
      gerarCodigoInterno: false,
    });
    expect(ncmSchema.safeParse('123').success).toBe(false);
  });

  it('rejeita preço fracionado, dois principais e compatibilidade ambígua', () => {
    const base = { nome: 'X1', categoriaId: ID, precoVenda: 49.9 };
    expect(criarProdutoSchema.safeParse(base).success).toBe(false);
    const doisPrincipais = atualizarProdutoSchema.safeParse({
      fornecedores: [
        { fornecedorId: ID, principal: true },
        { fornecedorId: '01a25774-ddcb-71c7-955f-fb10c3b86551', principal: true },
      ],
    });
    expect(doisPrincipais.success).toBe(false);
    const ambigua = criarProdutoSchema.safeParse({
      ...base,
      precoVenda: 100,
      variacoes: [{ compatibilidades: [{ modeloAparelhoId: ID, conectorId: ID }] }],
    });
    expect(ambigua.success).toBe(false);
  });
});
