import { describe, expect, it } from 'vitest';
import {
  decodificar,
  faltaNoMapeamento,
  type Folha,
  montarLinhas,
  nomeColuna,
  sugerirMapeamento,
} from './planilha';

describe('importação: leitura da planilha', () => {
  it('sugere as colunas pelos títulos usuais', () => {
    const cabecalho = [
      'Código',
      'Descrição',
      'Grupo',
      'Cor',
      'Modelo',
      'Cód. Barras',
      'Preço de Venda (R$)',
      'Custo',
      'Qtd',
      'Observação',
    ];
    expect(sugerirMapeamento(cabecalho)).toEqual({
      sku: 0,
      produto: 1,
      categoria: 2,
      cor: 3,
      modelos: 4,
      codigoBarras: 5,
      precoVenda: 6,
      custo: 7,
      quantidade: 8,
    });
    expect(sugerirMapeamento(['Cód. Barras', 'Descrição', 'Qtd. Estoque'])).toEqual({
      codigoBarras: 0,
      produto: 1,
      quantidade: 2,
    });
    expect(sugerirMapeamento(['Produto', 'Categoria', 'Código de barras', 'EAN'])).toEqual({
      produto: 0,
      categoria: 1,
      codigoBarras: 2,
    });
  });

  it('exige produto + categoria, ou SKU', () => {
    expect(faltaNoMapeamento({ produto: 0 })).toMatch(/Produto e Categoria/);
    expect(faltaNoMapeamento({ produto: 0, categoria: 1 })).toBeNull();
    expect(faltaNoMapeamento({ sku: 3 })).toBeNull();
  });

  it('monta as linhas com o número da linha da planilha e ignora linhas vazias', () => {
    const folha: Folha = {
      nome: 'Plan1',
      linhas: [
        ['Produto', 'Categoria', 'Preço', 'Qtd', 'SKU'],
        ['Capinha', 'Capinhas', 49.9, 10, 1234],
        [null, null, null, null, null],
        ['Película', 'Películas', '29,90', null, null],
      ],
    };
    const linhas = montarLinhas(
      folha,
      { produto: 0, categoria: 1, precoVenda: 2, quantidade: 3, sku: 4 },
      true,
    );
    expect(linhas).toEqual([
      {
        linha: 2,
        produto: 'Capinha',
        categoria: 'Capinhas',
        precoVenda: 49.9,
        quantidade: 10,
        sku: '1234',
      },
      { linha: 4, produto: 'Película', categoria: 'Películas', precoVenda: '29,90' },
    ]);
  });

  it('CSV do Excel em Windows-1252 é lido com acentos', () => {
    // "Película;Preço" em Windows-1252.
    const bytes = new Uint8Array([80, 101, 108, 237, 99, 117, 108, 97, 59, 80, 114, 101, 231, 111]);
    expect(decodificar(bytes.buffer)).toBe('Película;Preço');
    const utf8 = new TextEncoder().encode(`${String.fromCharCode(0xfeff)}Película;Preço`);
    expect(decodificar(utf8.buffer as ArrayBuffer)).toBe('Película;Preço');
  });

  it('nomeia colunas como o Excel', () => {
    expect(nomeColuna(0, 'Produto')).toBe('A — Produto');
    expect(nomeColuna(27, null)).toBe('AB');
  });
});
