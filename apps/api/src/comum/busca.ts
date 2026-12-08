import { type AnyColumn, eq, isNull, or, type SQL } from 'drizzle-orm';

/** Escapa os curingas do LIKE (% e _) digitados pelo usuário. */
export function escaparLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Padrão LIKE "contém o texto". */
export function contem(texto: string): string {
  return `%${escaparLike(texto)}%`;
}

/** Padrão LIKE "começa com o texto". */
export function comecaCom(texto: string): string {
  return `${escaparLike(texto)}%`;
}

/** Itens do catálogo padrão (sem empresa) ou da própria empresa. */
export function visivelPara(coluna: AnyColumn, empresaId: string): SQL {
  return or(isNull(coluna), eq(coluna, empresaId))!;
}
