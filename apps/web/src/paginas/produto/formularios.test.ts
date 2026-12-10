import type { ProdutoDto } from '@loja/shared';
import { describe, expect, it } from 'vitest';
import { corpoProduto, valoresProduto } from './CamposProduto';
import { erroNasLinhas, type LinhaGrade, paraVariacoes } from './GeradorGrade';

const linha = (mudanca: Partial<LinhaGrade> = {}): LinhaGrade => ({
  chave: 'x',
  compatibilidades: [{ modeloAparelhoId: 'm13' }],
  modelos: ['iPhone 13'],
  conector: null,
  corId: 'preto',
  corNome: 'Preto',
  complemento: '',
  sku: '',
  preco: '',
  codigo: '',
  gerarInterno: false,
  ...mudanca,
});

describe('linhas da grade → variações', () => {
  it('deixa o SKU para o sistema sugerir e o preço seguir o do produto quando vazios', () => {
    expect(paraVariacoes([linha()])).toEqual([
      {
        sku: undefined,
        corId: 'preto',
        complemento: null,
        precoVenda: null,
        compatibilidades: [{ modeloAparelhoId: 'm13' }],
        codigosBarras: [],
        gerarCodigoInterno: false,
      },
    ]);
  });

  it('envia SKU, preço em centavos, complemento e código de barras digitados', () => {
    const [v] = paraVariacoes([
      linha({ sku: 'CAP-13', preco: '59,90', complemento: ' 1m ', codigo: ' 789123 ' }),
    ]);
    expect(v).toMatchObject({
      sku: 'CAP-13',
      precoVenda: 5990,
      complemento: '1m',
      codigosBarras: ['789123'],
    });
  });

  it('aponta a linha com preço inválido', () => {
    expect(erroNasLinhas([linha({ preco: '10' })])).toBeNull();
    expect(erroNasLinhas([linha(), linha({ preco: 'abc', corNome: 'Azul' })])).toBe(
      'Preço inválido na variação iPhone 13 · Azul: use o formato 49,90.',
    );
  });
});

describe('formulário do produto → corpo da API', () => {
  const produto = {
    id: 'p1',
    nome: 'Capinha',
    categoria: { id: 'cat', nome: 'Capinhas', exigeCompatibilidade: true, usaCor: true },
    tipo: null,
    marca: null,
    material: null,
    descricao: null,
    precoVenda: 4990,
    ncm: null,
    ativo: true,
    fornecedores: [
      { fornecedor: { id: 'f1', nome: 'A' }, principal: true, codigoFornecedor: 'A-1' },
      { fornecedor: { id: 'f2', nome: 'B' }, principal: false, codigoFornecedor: 'B-9' },
    ],
    variacoes: [],
  } as unknown as ProdutoDto;

  it('ida e volta mantém fornecedores e preço', () => {
    const corpo = corpoProduto(valoresProduto(produto), produto);
    expect(corpo.precoVenda).toBe(4990);
    expect(corpo.fornecedores).toEqual([
      { fornecedorId: 'f1', principal: true, codigoFornecedor: 'A-1' },
      { fornecedorId: 'f2', principal: false, codigoFornecedor: 'B-9' },
    ]);
  });

  it('troca o principal sem duplicar e sem perder o código dos demais', () => {
    const v = valoresProduto(produto);
    const corpo = corpoProduto(
      { ...v, fornecedorPrincipalId: 'f2', codigoFornecedor: '', outrosFornecedores: ['f1', 'f2'] },
      produto,
    );
    expect(corpo.fornecedores).toEqual([
      { fornecedorId: 'f2', principal: true, codigoFornecedor: null },
      { fornecedorId: 'f1', principal: false, codigoFornecedor: 'A-1' },
    ]);
  });
});
