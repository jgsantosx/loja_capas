import { describe, expect, it } from 'vitest';
import {
  calcularVenda,
  criarVendaSchema,
  descontoAcimaDoLimite,
  percentualDesconto,
  problemaNosPagamentos,
  ratearDesconto,
  trocoDosPagamentos,
} from './vendas.js';

describe('ratearDesconto', () => {
  it('divide proporcionalmente e fecha o centavo pelo maior resto', () => {
    expect(ratearDesconto([100, 100, 100], 10)).toEqual([4, 3, 3]);
    expect(ratearDesconto([1000, 3000], 100)).toEqual([25, 75]);
    expect(ratearDesconto([3333, 6667], 1000)).toEqual([333, 667]);
    expect(ratearDesconto([500, 0, 500], 1)).toEqual([1, 0, 0]);
    expect(ratearDesconto([100, 200], 0)).toEqual([0, 0]);
  });

  it('a soma é sempre exata, inclusive com valores grandes', () => {
    let semente = 42;
    const aleatorio = () => (semente = (semente * 1_103_515_245 + 12_345) % 2 ** 31);
    for (let n = 0; n < 500; n++) {
      const valores = Array.from({ length: 1 + (aleatorio() % 12) }, () => aleatorio() % 5_000_000);
      const soma = valores.reduce((a, v) => a + v, 0);
      const desconto = soma === 0 ? 0 : aleatorio() % (soma + 1);
      const partes = ratearDesconto(valores, desconto);
      expect(partes.reduce((a, v) => a + v, 0)).toBe(desconto);
      partes.forEach((p, i) => expect(p).toBeLessThanOrEqual(valores[i]!));
    }
  });
});

describe('calcularVenda', () => {
  it('aplica desconto do item, rateia o geral e fecha o total', () => {
    const c = calcularVenda(
      [
        { quantidade: 2, precoUnitario: 4990, descontoItem: 980 }, // 9980 − 980 = 9000
        { quantidade: 1, precoUnitario: 3000, descontoItem: 0 }, // 3000
      ],
      1200,
    );
    expect(c.subtotal).toBe(12_980);
    expect(c.descontoItens).toBe(980);
    expect(c.descontoTotal).toBe(2180);
    expect(c.itens.map((i) => i.descontoRateado)).toEqual([900, 300]);
    expect(c.itens.map((i) => i.total)).toEqual([8100, 2700]);
    expect(c.total).toBe(10_800);
    expect(percentualDesconto(c)).toBe(16.8); // 2180 ÷ 12980 = 16,795%
  });
});

describe('limite de desconto do vendedor', () => {
  it('10% exatos passa; um centavo a mais não', () => {
    expect(descontoAcimaDoLimite({ subtotal: 10_000, descontoTotal: 1000 }, 10)).toBe(false);
    expect(descontoAcimaDoLimite({ subtotal: 10_000, descontoTotal: 1001 }, 10)).toBe(true);
    expect(descontoAcimaDoLimite({ subtotal: 3333, descontoTotal: 333 }, 10)).toBe(false);
    expect(descontoAcimaDoLimite({ subtotal: 3333, descontoTotal: 334 }, 10)).toBe(true);
    expect(descontoAcimaDoLimite({ subtotal: 10_000, descontoTotal: 750 }, 7.5)).toBe(false);
    expect(descontoAcimaDoLimite({ subtotal: 10_000, descontoTotal: 1 }, 0)).toBe(true);
  });
});

describe('pagamentos (V5)', () => {
  const dinheiro = (valor: number, valorRecebido: number | null = null) => ({
    tipo: 'DINHEIRO' as const,
    valor,
    parcelas: 1,
    valorRecebido,
  });

  it('aceita soma exata, com troco em dinheiro', () => {
    const pagamentos = [
      { tipo: 'PIX' as const, valor: 3000, parcelas: 1, valorRecebido: null },
      dinheiro(2000, 5000),
    ];
    expect(problemaNosPagamentos(5000, pagamentos)).toBeNull();
    expect(trocoDosPagamentos(pagamentos)).toBe(3000);
  });

  it('recusa soma diferente, troco fora do dinheiro e parcelas fora do crédito', () => {
    expect(problemaNosPagamentos(5000, [dinheiro(4000)])).toMatch(/Faltam R\$\s10,00/);
    expect(problemaNosPagamentos(5000, [dinheiro(6000)])).toMatch(/passam do total/);
    expect(problemaNosPagamentos(5000, [dinheiro(5000, 4000)])).toMatch(/menor/);
    expect(
      problemaNosPagamentos(5000, [{ tipo: 'PIX', valor: 5000, parcelas: 1, valorRecebido: 6000 }]),
    ).toMatch(/Troco só em dinheiro/);
    expect(
      problemaNosPagamentos(5000, [
        { tipo: 'DEBITO', valor: 5000, parcelas: 2, valorRecebido: null },
      ]),
    ).toMatch(/Parcelas só/);
    expect(
      problemaNosPagamentos(5000, [
        { tipo: 'CREDITO', valor: 5000, parcelas: 3, valorRecebido: null },
      ]),
    ).toBeNull();
    expect(problemaNosPagamentos(5000, [])).toMatch(/forma de pagamento/);
    expect(problemaNosPagamentos(0, [])).toBeNull();
  });
});

describe('criarVendaSchema', () => {
  const base = {
    chaveIdempotencia: '0193a6e2-5b7c-7cc0-8d3e-0123456789ab',
    itens: [
      {
        variacaoId: '0193a6e2-5b7c-7cc0-8d3e-0123456789ac',
        quantidade: 1,
        precoUnitario: 1000,
      },
    ],
  };

  it('recusa desconto maior que o item ou que a venda (V4)', () => {
    const item = criarVendaSchema.safeParse({
      ...base,
      itens: [{ ...base.itens[0], descontoItem: 1001 }],
    });
    expect(item.success).toBe(false);
    expect(item.error?.issues[0]?.path).toEqual(['itens', 0, 'descontoItem']);
    const geral = criarVendaSchema.safeParse({ ...base, descontoGeral: 1001 });
    expect(geral.error?.issues[0]?.path).toEqual(['descontoGeral']);
    expect(criarVendaSchema.safeParse({ ...base, descontoGeral: 1000 }).success).toBe(true);
  });
});
