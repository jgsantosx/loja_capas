import { describe, expect, it } from 'vitest';
import { criarDevolucaoSchema, valorDaDevolucao } from './devolucoes.js';
import { criarVendaSchema } from './vendas.js';

describe('valor da devolução (regra D2)', () => {
  it('é proporcional ao que o cliente pagou pelo item, já com desconto', () => {
    const item = { quantidade: 2, total: 8980 }; // 2 × 49,90 com 10,00 de desconto
    expect(valorDaDevolucao(item, { quantidade: 0, valor: 0 }, 1)).toBe(4490);
    expect(valorDaDevolucao(item, { quantidade: 0, valor: 0 }, 2)).toBe(8980);
  });

  it('arredonda sobre o acumulado: aos poucos ou de uma vez, soma o total do item', () => {
    const item = { quantidade: 3, total: 2999 };
    let ja = { quantidade: 0, valor: 0 };
    const partes: number[] = [];
    for (let i = 0; i < 3; i++) {
      const v = valorDaDevolucao(item, ja, 1);
      partes.push(v);
      ja = { quantidade: ja.quantidade + 1, valor: ja.valor + v };
    }
    expect(partes).toEqual([1000, 999, 1000]);
    expect(valorDaDevolucao(item, { quantidade: 0, valor: 0 }, 3)).toBe(2999);
  });

  it('nunca passa do que falta devolver (mesmo depois de cancelamentos fora de ordem)', () => {
    const item = { quantidade: 3, total: 100 };
    // Já devolvidas 2 por 68 (uma do meio foi cancelada e refeita): a última leva só 32.
    expect(valorDaDevolucao(item, { quantidade: 2, valor: 68 }, 1)).toBe(32);
    expect(valorDaDevolucao(item, { quantidade: 1, valor: 34 }, 1)).toBe(33);
    expect(valorDaDevolucao({ quantidade: 1, total: 0 }, { quantidade: 0, valor: 0 }, 1)).toBe(0);
  });
});

describe('pedidos', () => {
  const base = {
    chaveIdempotencia: '0193f6b0-0000-7000-8000-000000000001',
    vendaId: '0193f6b0-0000-7000-8000-000000000002',
    itens: [
      { vendaItemId: '0193f6b0-0000-7000-8000-000000000003', quantidade: 1, destino: 'ESTOQUE' },
    ],
    motivo: 'Não serviu',
  };

  it('reembolso exige a forma; vale não aceita forma', () => {
    expect(criarDevolucaoSchema.safeParse({ ...base, restituicao: 'VALE' }).success).toBe(true);
    expect(criarDevolucaoSchema.safeParse({ ...base, restituicao: 'REEMBOLSO' }).success).toBe(
      false,
    );
    expect(
      criarDevolucaoSchema.safeParse({
        ...base,
        restituicao: 'VALE',
        formaReembolsoId: '0193f6b0-0000-7000-8000-000000000004',
      }).success,
    ).toBe(false);
  });

  it('a venda não aceita vale maior que o total (vale não dá troco)', () => {
    const venda = {
      chaveIdempotencia: '0193f6b0-0000-7000-8000-000000000005',
      itens: [
        { variacaoId: '0193f6b0-0000-7000-8000-000000000006', quantidade: 1, precoUnitario: 1990 },
      ],
    };
    const vale = (valor: number) => [
      { devolucaoId: '0193f6b0-0000-7000-8000-000000000007', valor },
    ];
    expect(criarVendaSchema.safeParse({ ...venda, vales: vale(1990) }).success).toBe(true);
    const demais = criarVendaSchema.safeParse({ ...venda, vales: vale(1991) });
    expect(demais.success).toBe(false);
    expect(JSON.stringify(demais.error)).toContain('não dá troco');
  });
});
