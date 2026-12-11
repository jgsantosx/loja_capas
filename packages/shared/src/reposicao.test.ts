import { describe, expect, it } from 'vitest';
import {
  atualizarMinimoMaximoSchema,
  compararPrioridade,
  diasDaMedia,
  diasRestantes,
  filtroReposicaoSchema,
  mediaDiaria,
  situacaoReposicao,
  sugestaoCompra,
  textoPedido,
} from './reposicao.js';

describe('situação (R2)', () => {
  it('sem estoque quando o saldo é zero ou negativo', () => {
    expect(situacaoReposicao(0, null)).toBe('SEM_ESTOQUE');
    expect(situacaoReposicao(-3, 5)).toBe('SEM_ESTOQUE');
  });

  it('baixo só com mínimo maior que zero e saldo até o mínimo', () => {
    expect(situacaoReposicao(3, 3)).toBe('BAIXO');
    expect(situacaoReposicao(1, 3)).toBe('BAIXO');
    expect(situacaoReposicao(4, 3)).toBeNull();
    expect(situacaoReposicao(1, 0)).toBeNull();
    expect(situacaoReposicao(1, null)).toBeNull();
  });

  it('máximo zero: a loja não trabalha com o item, nunca é alerta', () => {
    expect(situacaoReposicao(0, null, 0)).toBeNull();
    expect(situacaoReposicao(-1, 0, 0)).toBeNull();
  });
});

describe('sugestão de compra (R3)', () => {
  const base = { saldo: 2, minimo: 3, maximo: null, vendidos: 0, dias: 30 };

  it('com máximo: completa até o máximo', () => {
    expect(sugestaoCompra({ ...base, maximo: 10 }, 30)).toEqual({
      quantidade: 8,
      criterio: 'MAXIMO',
    });
    // Máximo vale mesmo com histórico de vendas.
    expect(sugestaoCompra({ ...base, maximo: 10, vendidos: 300 }, 30).quantidade).toBe(8);
  });

  it('sem máximo e com vendas: média × cobertura + mínimo − saldo', () => {
    // 15 vendidos em 30 dias = 0,5/dia × 30 dias = 15 + 3 − 2 = 16
    expect(sugestaoCompra({ ...base, vendidos: 15 }, 30)).toEqual({
      quantidade: 16,
      criterio: 'VENDAS',
    });
    // 0,5/dia × 45 dias = 22,5 + 1 → 23,5 → 24 (arredonda para cima)
    expect(sugestaoCompra({ ...base, vendidos: 15 }, 45).quantidade).toBe(24);
  });

  it('conta com inteiros: 7 vendas em 30 dias para 30 dias é 7, não 8', () => {
    expect(
      sugestaoCompra({ saldo: 0, minimo: null, maximo: null, vendidos: 7, dias: 30 }, 30)
        .quantidade,
    ).toBe(7);
    expect(
      sugestaoCompra({ saldo: 0, minimo: null, maximo: null, vendidos: 1, dias: 3 }, 3).quantidade,
    ).toBe(1);
  });

  it('sem máximo e sem vendas: 2 × mínimo − saldo', () => {
    expect(sugestaoCompra(base, 30)).toEqual({ quantidade: 4, criterio: 'MINIMO' });
    expect(sugestaoCompra({ ...base, minimo: null, saldo: 0 }, 30).quantidade).toBe(0);
  });

  it('nunca sugere menos que zero', () => {
    expect(sugestaoCompra({ ...base, saldo: 20, maximo: 10 }, 30).quantidade).toBe(0);
    expect(sugestaoCompra({ ...base, saldo: 20 }, 30).quantidade).toBe(0);
    expect(sugestaoCompra({ ...base, saldo: 50, vendidos: 3 }, 30).quantidade).toBe(0);
  });

  it('saldo negativo conta como zero', () => {
    expect(sugestaoCompra({ ...base, saldo: -4, maximo: 10 }, 30).quantidade).toBe(10);
    expect(sugestaoCompra({ ...base, saldo: -4 }, 30).quantidade).toBe(6);
  });
});

describe('média e dias restantes (R4)', () => {
  it('janela configurada, ou menos para item novo (mínimo 7 dias)', () => {
    expect(diasDaMedia(30, null)).toBe(30);
    expect(diasDaMedia(30, 90)).toBe(30);
    expect(diasDaMedia(30, 12)).toBe(12);
    expect(diasDaMedia(30, 2)).toBe(7);
    expect(diasDaMedia(10, 2)).toBe(7);
  });

  it('média por dia com duas casas', () => {
    expect(mediaDiaria(14, 30)).toBe(0.47);
    expect(mediaDiaria(0, 30)).toBe(0);
  });

  it('dias restantes: 0 sem saldo; sem venda não dá para prever', () => {
    expect(diasRestantes(0, 10, 30)).toBe(0);
    expect(diasRestantes(-2, 0, 30)).toBe(0);
    expect(diasRestantes(3, 0, 30)).toBeNull();
    // 5 em estoque, 2 por dia → 2 dias (inteiros)
    expect(diasRestantes(5, 60, 30)).toBe(2);
  });

  it('ordena por dias restantes, depois quem vende mais, depois SKU', () => {
    const itens = [
      { sku: 'D', diasRestantes: null, vendidos: 0, dias: 30 },
      { sku: 'C', diasRestantes: 5, vendidos: 3, dias: 30 },
      { sku: 'B', diasRestantes: 0, vendidos: 1, dias: 30 },
      { sku: 'A', diasRestantes: 0, vendidos: 9, dias: 30 },
      { sku: 'E', diasRestantes: 0, vendidos: 1, dias: 30 },
      // 3 em 7 dias vende mais por dia que 9 em 30
      { sku: 'F', diasRestantes: 0, vendidos: 3, dias: 7 },
    ];
    expect(itens.sort(compararPrioridade).map((i) => i.sku)).toEqual([
      'F',
      'A',
      'B',
      'E',
      'C',
      'D',
    ]);
  });
});

describe('validações', () => {
  const id = '0190a000-0000-7000-8000-000000000001';
  const outro = '0190a000-0000-7000-8000-000000000002';

  it('edição em massa: máximo não menor que o mínimo, sem repetir item', () => {
    expect(
      atualizarMinimoMaximoSchema.safeParse({ itens: [{ variacaoId: id, minimo: 2, maximo: 6 }] })
        .success,
    ).toBe(true);
    expect(
      atualizarMinimoMaximoSchema.safeParse({
        itens: [{ variacaoId: id, minimo: null, maximo: null }],
      }).success,
    ).toBe(true);
    const menor = atualizarMinimoMaximoSchema.safeParse({
      itens: [{ variacaoId: id, minimo: 5, maximo: 3 }],
    });
    expect(menor.success).toBe(false);
    expect(menor.error?.issues[0]?.message).toBe('O máximo não pode ser menor que o mínimo');
    expect(
      atualizarMinimoMaximoSchema.safeParse({
        itens: [
          { variacaoId: id, minimo: 1, maximo: 2 },
          { variacaoId: id, minimo: 1, maximo: 3 },
        ],
      }).success,
    ).toBe(false);
    expect(
      atualizarMinimoMaximoSchema.safeParse({
        itens: [
          { variacaoId: id, minimo: 1, maximo: 2 },
          { variacaoId: outro, minimo: -1, maximo: 3 },
        ],
      }).success,
    ).toBe(false);
  });

  it('filtro aceita fornecedor NENHUM', () => {
    expect(filtroReposicaoSchema.parse({ fornecedorId: 'NENHUM' }).fornecedorId).toBe('NENHUM');
    expect(filtroReposicaoSchema.safeParse({ fornecedorId: 'outro' }).success).toBe(false);
    expect(filtroReposicaoSchema.parse({ comSugestao: 'true' }).comSugestao).toBe(true);
  });
});

describe('texto do pedido', () => {
  it('lista só as linhas com quantidade, com o código do fornecedor', () => {
    expect(
      textoPedido('Distribuidora X', [
        {
          quantidade: 10,
          descricao: 'Capinha · Preto · iPhone 13',
          sku: 'CAP-1',
          codigoFornecedor: 'AB-9',
        },
        { quantidade: 0, descricao: 'Película', sku: 'PEL-1', codigoFornecedor: null },
        { quantidade: 1, descricao: 'Cabo USB-C', sku: 'CAB-1', codigoFornecedor: null },
      ]),
    ).toBe(
      [
        'Pedido — Distribuidora X',
        '',
        '10 × Capinha · Preto · iPhone 13 (cód. AB-9; SKU CAP-1)',
        '1 × Cabo USB-C (SKU CAB-1)',
        '',
        'Total: 11 unidades em 2 itens',
      ].join('\n'),
    );
  });
});
