import { describe, expect, it } from 'vitest';
import {
  centavosDoCusto,
  custoDeCentavos,
  custoDoBanco,
  custoParaBanco,
  custoParaNumero,
  mediaAposEntrada,
  mediaAposRemoverEntrada,
} from './custo.js';

const c = custoDeCentavos;

describe('conversões de custo', () => {
  it('centavos inteiros: metade arredonda para longe do zero, como no PostgreSQL', () => {
    expect(centavosDoCusto(custoDoBanco('1234.4999'))).toBe(1234);
    expect(centavosDoCusto(custoDoBanco('1234.5000'))).toBe(1235);
    expect(centavosDoCusto(custoDoBanco('-1234.5000'))).toBe(-1235);
    expect(centavosDoCusto(custoDoBanco('-1234.4999'))).toBe(-1234);
    expect(centavosDoCusto(3n * custoDoBanco('333.3333'))).toBe(1000);
  });

  it('ida e volta com o formato NUMERIC do banco', () => {
    for (const texto of ['0.0000', '1234.5678', '99999999.9999', '0.0001', '10.5000']) {
      expect(custoParaBanco(custoDoBanco(texto))).toBe(texto);
    }
    expect(custoDoBanco('12.5')).toBe(125000n);
    expect(custoDoBanco('7')).toBe(70000n);
    expect(custoParaNumero(custoDoBanco('1234.5678'))).toBe(1234.5678);
  });
});

describe('custo médio (regra C1)', () => {
  it('primeira entrada ou saldo zerado: vale o custo da entrada', () => {
    expect(mediaAposEntrada(0, 0n, 10, c(1000))).toBe(c(1000));
    expect(mediaAposEntrada(0, c(500), 3, c(1000))).toBe(c(1000));
  });

  it('saldo negativo: vale o custo da entrada (não mistura com custo de unidades que faltam)', () => {
    expect(mediaAposEntrada(-2, c(500), 10, c(1000))).toBe(c(1000));
  });

  it('média ponderada entre o que havia e o que entrou', () => {
    // 10 a R$ 10,00 + 30 a R$ 14,00 = 40 a R$ 13,00
    expect(mediaAposEntrada(10, c(1000), 30, c(1400))).toBe(c(1300));
  });

  it('arredonda na 4ª casa, metade para cima', () => {
    // (1 × 1000 + 2 × 1001) / 3 = 1000,6666… → 1000,6667
    expect(custoParaBanco(mediaAposEntrada(1, c(1000), 2, c(1001)))).toBe('1000.6667');
    // (1 × 0 + 1 × 1) / 2 = 0,5 centavo exato
    expect(custoParaBanco(mediaAposEntrada(1, 0n, 1, c(1)))).toBe('0.5000');
  });

  it('entrada a custo zero (brinde do fornecedor) puxa a média para baixo', () => {
    expect(mediaAposEntrada(10, c(1000), 10, 0n)).toBe(c(500));
  });
});

describe('estorno de entrada', () => {
  it('desfaz a média quando ainda há saldo', () => {
    // 40 a R$ 13,00; estorna 30 a R$ 14,00 → 10 a R$ 10,00
    expect(mediaAposRemoverEntrada(40, c(1300), 30, c(1400))).toBe(c(1000));
  });

  it('sem saldo restante, mantém o custo médio', () => {
    expect(mediaAposRemoverEntrada(30, c(1400), 30, c(1400))).toBe(c(1400));
    expect(mediaAposRemoverEntrada(5, c(1400), 30, c(1400))).toBe(c(1400));
  });

  it('conta negativa (as unidades caras já saíram) mantém o custo médio', () => {
    expect(mediaAposRemoverEntrada(2, c(100), 1, c(1000))).toBe(c(100));
  });
});
