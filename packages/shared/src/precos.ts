import { z } from 'zod';

/**
 * Valores em dinheiro trafegam e são guardados em centavos (inteiros), sem arredondamento de
 * ponto flutuante. A conversão de/para texto ("49,90") fica só na interface.
 */

/** Até R$ 999.999,99. */
export const PRECO_MAXIMO = 99_999_999;

export const precoSchema = z
  .number()
  .int('Informe o valor em centavos (número inteiro)')
  .min(0, 'O valor não pode ser negativo')
  .max(PRECO_MAXIMO, 'Valor alto demais');

const formatoReal = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** 4990 → "R$ 49,90". */
export function formatarPreco(centavos: number): string {
  return formatoReal.format(centavos / 100);
}

/**
 * Texto digitado → centavos. Aceita "49,90", "49.90", "R$ 1.234,56", "1234" e "1.234".
 * Devolve `null` se não for um valor válido.
 */
export function lerPreco(texto: string): number | null {
  const limpo = texto.replace(/R\$|\s/g, '');
  if (!/^\d[\d.,]*$/.test(limpo)) return null;
  const ultimoSeparador = Math.max(limpo.lastIndexOf(','), limpo.lastIndexOf('.'));
  const casasDepois = ultimoSeparador === -1 ? 0 : limpo.length - ultimoSeparador - 1;
  // Separador seguido de 1 ou 2 dígitos é decimal; de 3, é milhar ("1.234").
  const temDecimal = ultimoSeparador !== -1 && casasDepois > 0 && casasDepois <= 2;
  const inteiro = (temDecimal ? limpo.slice(0, ultimoSeparador) : limpo).replace(/[.,]/g, '');
  const decimal = temDecimal ? limpo.slice(ultimoSeparador + 1).padEnd(2, '0') : '00';
  if (inteiro === '' || !/^\d+$/.test(inteiro)) return null;
  const centavos = Number(inteiro) * 100 + Number(decimal);
  return centavos <= PRECO_MAXIMO ? centavos : null;
}
