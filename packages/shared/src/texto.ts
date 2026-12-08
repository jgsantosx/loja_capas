import { z } from 'zod';

/**
 * Caracteres que não se decompõem em letra + acento, com a mesma troca que o `unaccent` do
 * banco faz. Mantém `normalizarChave` igual a `normalizar_texto()` (há teste comparando as duas).
 */
const TROCAS_UNACCENT: Record<string, string> = {
  ª: 'a',
  º: 'o',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  '‐': '-',
  '‑': '-',
  '‒': '-',
  '–': '-',
  '—': '-',
  '―': '-',
  '−': '-',
  '‘': "'",
  '’': "'",
  '‛': "'",
  '‚': ',',
  '“': '"',
  '”': '"',
  '„': ',,',
  '…': '...',
  '½': '1/2',
  '×': '*',
};
const PADRAO_TROCAS = new RegExp(`[${Object.keys(TROCAS_UNACCENT).join('')}]`, 'g');

/**
 * Chave de comparação de nomes: minúsculas, sem acentos, espaços simples.
 * É o mesmo critério da função `normalizar_texto` do banco, que garante a unicidade
 * ("Preto", "preto" e "PRETO" são a mesma cor — regra K5).
 */
export function normalizarChave(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(PADRAO_TROCAS, (c) => TROCAS_UNACCENT[c]!)
    .trim()
    .replace(/\s+/g, ' ');
}

/** Nome de item de cadastro (cor, marca, material, categoria, modelo…). */
export const nomeCadastroSchema = z.string().trim().min(1).max(80);

/** Texto opcional: string vazia vira `null`. */
export const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();

/** Aplica o schema, mas aceita string vazia como "sem valor" (`null`). */
export function opcionalVazio<T extends z.ZodType<unknown, string>>(schema: T) {
  return z
    .union([z.literal(''), schema])
    .transform((v) => (v === '' ? null : (v as z.output<T>)))
    .nullable();
}

/**
 * Telefone brasileiro: aceita qualquer pontuação e o prefixo +55.
 * Guarda só os dígitos: DDD + número (10 dígitos fixo, 11 celular).
 */
export const telefoneSchema = z
  .string()
  .trim()
  .transform((v) => {
    const digitos = v.replace(/\D/g, '');
    return digitos.length >= 12 && digitos.startsWith('55') ? digitos.slice(2) : digitos;
  })
  .refine((v) => /^[1-9]{2}(9\d{8}|[2-5]\d{7})$/.test(v), {
    message: 'Telefone inválido: informe DDD + número',
  });

export const cepSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ''))
  .refine((v) => /^\d{8}$/.test(v), { message: 'CEP inválido' });

export const UFS = [
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
] as const;
export type Uf = (typeof UFS)[number];
