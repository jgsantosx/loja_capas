import { z } from 'zod';
import { booleanoConsultaSchema } from './comum.js';
import { nomeCadastroSchema } from './texto.js';

/* ── Categorias (2 níveis: categoria → tipo) ─────────────────────────────── */

export const criarCategoriaSchema = z
  .object({
    nome: nomeCadastroSchema,
    /** Produtos desta categoria só podem ser salvos com modelo/conector compatível (regra K2). */
    exigeCompatibilidade: z.boolean().default(false),
    /** Produtos desta categoria têm cor (capinhas sim; películas normalmente não). */
    usaCor: z.boolean().default(true),
  })
  .strict();
export type CriarCategoria = z.infer<typeof criarCategoriaSchema>;

export const criarTipoSchema = z.object({ nome: nomeCadastroSchema }).strict();
export type CriarTipo = z.infer<typeof criarTipoSchema>;

/** Para tipos, só `nome` e `ativo`: compatibilidade e cor são definidas na categoria. */
export const atualizarCategoriaSchema = z
  .object({
    nome: nomeCadastroSchema,
    ativo: z.boolean(),
    exigeCompatibilidade: z.boolean(),
    usaCor: z.boolean(),
  })
  .partial()
  .strict();
export type AtualizarCategoria = z.infer<typeof atualizarCategoriaSchema>;

export const filtroCategoriasSchema = z.object({ ativo: booleanoConsultaSchema.optional() });
export type FiltroCategorias = z.infer<typeof filtroCategoriasSchema>;

export interface TipoDto {
  id: string;
  nome: string;
  ativo: boolean;
}

export interface CategoriaDto {
  id: string;
  nome: string;
  ativo: boolean;
  exigeCompatibilidade: boolean;
  usaCor: boolean;
  tipos: TipoDto[];
}

/* ── Listas simples: marcas de acessório, cores, materiais ──────────────── */

export const filtroListaSchema = z.object({
  busca: z.string().trim().max(80).optional(),
  ativo: booleanoConsultaSchema.optional(),
});
export type FiltroLista = z.infer<typeof filtroListaSchema>;

export const criarItemListaSchema = z.object({ nome: nomeCadastroSchema }).strict();
export type CriarItemLista = z.infer<typeof criarItemListaSchema>;

export const atualizarItemListaSchema = z
  .object({ nome: nomeCadastroSchema, ativo: z.boolean() })
  .partial()
  .strict();
export type AtualizarItemLista = z.infer<typeof atualizarItemListaSchema>;

export const hexCorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use o formato #RRGGBB')
  .transform((v) => v.toUpperCase());

export const criarCorSchema = z
  .object({ nome: nomeCadastroSchema, hex: hexCorSchema.nullable().default(null) })
  .strict();
export type CriarCor = z.infer<typeof criarCorSchema>;

export const atualizarCorSchema = z
  .object({ nome: nomeCadastroSchema, ativo: z.boolean(), hex: hexCorSchema.nullable() })
  .partial()
  .strict();
export type AtualizarCor = z.infer<typeof atualizarCorSchema>;

export interface ItemListaDto {
  id: string;
  nome: string;
  ativo: boolean;
}

export interface CorDto extends ItemListaDto {
  /** Cor aproximada para exibir na interface; `null` para "Transparente" e afins. */
  hex: string | null;
}
