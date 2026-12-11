import { z } from 'zod';
import { documentoSchema } from './documentos.js';
import { nomeSchema } from './comum.js';

/* ── Configurações da empresa ─────────────────────────────────────────────── */

const camposConfiguracoes = {
  /** Desconto máximo (%) que um vendedor pode dar sem gerente/admin (decisão 10). */
  descontoMaximoVendedorPct: z.number().min(0).max(100),
  /**
   * Saldo negativo é sempre bloqueado por padrão (regra E4). Ligado: gerente/admin pode
   * autorizar caso a caso. Desligado: bloqueio sem exceção.
   */
  permiteAutorizarEstoqueNegativo: z.boolean(),
  /** Dias de cobertura usados na sugestão de compra (regra R3). */
  diasCoberturaReposicao: z.number().int().min(1).max(365),
  /** Janela, em dias, da venda média diária (regra R3). */
  janelaMediaVendasDias: z.number().int().min(7).max(365),
  /** Fuso horário das lojas: define o "dia" nos filtros e resumos de vendas. */
  fusoHorario: z.string().refine(fusoValido, { message: 'Fuso horário inválido' }),
};

/** "America/Sao_Paulo", "America/Manaus"… (nomes IANA, os mesmos do PostgreSQL). */
export function fusoValido(fuso: string): boolean {
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: fuso });
    return /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$/.test(fuso) || fuso === 'UTC';
  } catch {
    return false;
  }
}

export const configuracoesEmpresaSchema = z.object(camposConfiguracoes);
export type ConfiguracoesEmpresa = z.infer<typeof configuracoesEmpresaSchema>;

export const CONFIGURACOES_PADRAO: ConfiguracoesEmpresa = {
  descontoMaximoVendedorPct: 10,
  permiteAutorizarEstoqueNegativo: true,
  diasCoberturaReposicao: 30,
  janelaMediaVendasDias: 30,
  fusoHorario: 'America/Sao_Paulo',
};

/** Atualização parcial: só os campos enviados mudam. */
export const atualizarConfiguracoesSchema = z.object(camposConfiguracoes).partial().strict();
export type AtualizarConfiguracoes = z.infer<typeof atualizarConfiguracoesSchema>;

/**
 * Combina o que está gravado com os valores padrão. Campos ausentes ou inválidos
 * (ex.: gravados por uma versão antiga) caem no padrão.
 */
export function resolverConfiguracoes(armazenado: unknown): ConfiguracoesEmpresa {
  const resultado: Record<string, unknown> = { ...CONFIGURACOES_PADRAO };
  if (armazenado && typeof armazenado === 'object') {
    for (const [chave, schema] of Object.entries(camposConfiguracoes)) {
      const valor = (armazenado as Record<string, unknown>)[chave];
      const validado = schema.safeParse(valor);
      if (validado.success) resultado[chave] = validado.data;
    }
  }
  return resultado as ConfiguracoesEmpresa;
}

/* ── Empresa ──────────────────────────────────────────────────────────────── */

export const atualizarEmpresaSchema = z
  .object({
    nome: nomeSchema,
    documento: documentoSchema.nullable(),
    configuracoes: atualizarConfiguracoesSchema,
  })
  .partial()
  .strict();
export type AtualizarEmpresa = z.infer<typeof atualizarEmpresaSchema>;

export interface EmpresaDto {
  id: string;
  nome: string;
  documento: string | null;
  configuracoes: ConfiguracoesEmpresa;
}

/* ── Lojas ────────────────────────────────────────────────────────────────── */

export const codigoLojaSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(1)
  .max(20)
  .regex(/^[A-Z0-9_-]+$/, 'Use apenas letras, números, hífen ou sublinhado');

export const criarLojaSchema = z
  .object({
    nome: nomeSchema,
    codigo: codigoLojaSchema,
  })
  .strict();
export type CriarLoja = z.infer<typeof criarLojaSchema>;

export const atualizarLojaSchema = z
  .object({
    nome: nomeSchema,
    codigo: codigoLojaSchema,
    ativo: z.boolean(),
  })
  .partial()
  .strict();
export type AtualizarLoja = z.infer<typeof atualizarLojaSchema>;

export interface LojaDto {
  id: string;
  nome: string;
  codigo: string;
  ativo: boolean;
}
