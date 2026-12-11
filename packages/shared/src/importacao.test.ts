import { describe, expect, it } from 'vitest';
import {
  importacaoSchema,
  lerQuantidadePlanilha,
  lerValorPlanilha,
  separarAparelhos,
} from './importacao.js';

describe('leitura de células da planilha', () => {
  it('valor em dinheiro: célula numérica (reais) ou texto', () => {
    expect(lerValorPlanilha(49.9)).toBe(4990);
    expect(lerValorPlanilha(12.345)).toBe(1235);
    expect(lerValorPlanilha(0)).toBe(0);
    expect(lerValorPlanilha('49,90')).toBe(4990);
    expect(lerValorPlanilha('R$ 1.234,56')).toBe(123456);
    expect(lerValorPlanilha(-1)).toBeNull();
    expect(lerValorPlanilha(Number.NaN)).toBeNull();
    expect(lerValorPlanilha('dez')).toBeNull();
  });

  it('quantidade: inteiro de 0 a 100.000', () => {
    expect(lerQuantidadePlanilha(12)).toBe(12);
    expect(lerQuantidadePlanilha('12')).toBe(12);
    expect(lerQuantidadePlanilha('12,0')).toBe(12);
    expect(lerQuantidadePlanilha(0)).toBe(0);
    expect(lerQuantidadePlanilha(1.5)).toBeNull();
    expect(lerQuantidadePlanilha('1,5')).toBeNull();
    expect(lerQuantidadePlanilha(-3)).toBeNull();
    expect(lerQuantidadePlanilha(100_001)).toBeNull();
  });

  it('aparelhos separados por vírgula, ponto e vírgula, barra com espaços ou quebra de linha', () => {
    expect(separarAparelhos('iPhone 13, iPhone 14; Galaxy A15 / Moto G84\nRedmi 13C')).toEqual([
      'iPhone 13',
      'iPhone 14',
      'Galaxy A15',
      'Moto G84',
      'Redmi 13C',
    ]);
    expect(separarAparelhos('  ')).toEqual([]);
  });

  it('células vazias viram "sem valor"; números de texto continuam texto', () => {
    const r = importacaoSchema.parse({
      linhas: [{ linha: 2, produto: '  ', sku: 1234, precoVenda: ' ', quantidade: 3 }],
    });
    expect(r.linhas[0]).toMatchObject({
      produto: undefined,
      sku: '1234',
      precoVenda: undefined,
      quantidade: 3,
    });
  });
});
