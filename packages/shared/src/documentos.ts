import { z } from 'zod';

/**
 * Validação de CPF e CNPJ.
 *
 * O CNPJ já aceita o formato alfanumérico da Receita Federal (IN RFB 2.229/2024, novas inscrições
 * a partir de julho/2026): 12 posições com dígitos ou letras + 2 dígitos verificadores numéricos.
 * O cálculo usa o valor (código ASCII − 48) de cada caractere, o que mantém compatibilidade total
 * com o CNPJ só numérico.
 */

/** Remove pontuação e espaços, e passa letras para maiúsculas. */
export function normalizarDocumento(valor: string): string {
  return valor.replace(/[\s./-]/g, '').toUpperCase();
}

function todosIguais(valor: string): boolean {
  return /^(.)\1+$/.test(valor);
}

export function cpfValido(valor: string): boolean {
  const cpf = normalizarDocumento(valor);
  if (!/^\d{11}$/.test(cpf) || todosIguais(cpf)) return false;
  const digitos = [...cpf].map(Number);
  const dv = (quantidade: number): number => {
    let soma = 0;
    for (let i = 0; i < quantidade; i++) soma += digitos[i]! * (quantidade + 1 - i);
    return ((soma * 10) % 11) % 10;
  };
  return dv(9) === digitos[9] && dv(10) === digitos[10];
}

const PESOS_CNPJ_1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const PESOS_CNPJ_2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

function dvCnpj(base: string, pesos: number[]): number {
  let soma = 0;
  for (let i = 0; i < pesos.length; i++) soma += (base.charCodeAt(i) - 48) * pesos[i]!;
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

export function cnpjValido(valor: string): boolean {
  const cnpj = normalizarDocumento(valor);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || todosIguais(cnpj)) return false;
  const dv1 = dvCnpj(cnpj, PESOS_CNPJ_1);
  const dv2 = dvCnpj(cnpj, PESOS_CNPJ_2);
  return dv1 === Number(cnpj[12]) && dv2 === Number(cnpj[13]);
}

export type TipoDocumento = 'CPF' | 'CNPJ';

export function tipoDocumento(valor: string): TipoDocumento | null {
  if (cpfValido(valor)) return 'CPF';
  if (cnpjValido(valor)) return 'CNPJ';
  return null;
}

/** Aceita CPF ou CNPJ, com ou sem pontuação; devolve normalizado. */
export const documentoSchema = z
  .string()
  .trim()
  .transform(normalizarDocumento)
  .refine((v) => tipoDocumento(v) !== null, { message: 'CPF ou CNPJ inválido' });

export const cnpjSchema = z
  .string()
  .trim()
  .transform(normalizarDocumento)
  .refine(cnpjValido, { message: 'CNPJ inválido' });

export const cpfSchema = z
  .string()
  .trim()
  .transform(normalizarDocumento)
  .refine(cpfValido, { message: 'CPF inválido' });
