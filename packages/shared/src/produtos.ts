import { z } from 'zod';
import { booleanoConsultaSchema, idSchema, paginacaoSchema } from './comum.js';
import { precoSchema } from './precos.js';
import { SKU_REGEX } from './sku.js';
import type { EstoqueResumoDto } from './estoque.js';
import { opcionalVazio, textoOpcional } from './texto.js';

/*
 * Produto (a linha: "Capinha Anti Impacto") → Variações/SKU (cor + aparelhos compatíveis +
 * preço + códigos de barras). Decisão 2 em docs/arquitetura.md.
 */

export const skuSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(SKU_REGEX, 'SKU inválido: use letras, números, "-", "." ou "/" (até 40 caracteres)');

/** Código de barras: dígitos (EAN/GTIN) ou código alfanumérico próprio. Espaços são ignorados. */
export const codigoBarrasSchema = z
  .string()
  .transform((v) => v.replace(/\s/g, '').toUpperCase())
  .pipe(
    z
      .string()
      .regex(/^[0-9A-Z][0-9A-Z.-]{3,47}$/, 'Código de barras inválido (4 a 48 letras ou números)'),
  );

/** NCM (classificação fiscal): 8 dígitos; aceita pontuação ("3926.90.90"). */
export const ncmSchema = z
  .string()
  .transform((v) => v.replace(/\D/g, ''))
  .pipe(z.string().regex(/^\d{8}$/, 'NCM deve ter 8 dígitos'));

/** Um alvo de compatibilidade: um modelo de aparelho OU um conector (ex.: cabos USB-C). */
export const compatibilidadeSchema = z.union([
  z.object({ modeloAparelhoId: idSchema }).strict(),
  z.object({ conectorId: idSchema }).strict(),
]);
export type CompatibilidadeEntrada = z.infer<typeof compatibilidadeSchema>;

const listaCompatibilidades = z.array(compatibilidadeSchema).max(200);
const listaCodigos = z.array(codigoBarrasSchema).max(20);

export const variacaoEntradaSchema = z
  .object({
    /** Vazio: o sistema sugere a partir do produto, aparelho e cor. */
    sku: skuSchema.optional(),
    corId: idSchema.nullable().default(null),
    /** Detalhe que diferencia a variação além da cor/aparelho: "1 metro", "20W". */
    complemento: textoOpcional(40).default(null),
    /** Vazio: usa o preço do produto. */
    precoVenda: precoSchema.nullable().default(null),
    compatibilidades: listaCompatibilidades.default([]),
    codigosBarras: listaCodigos.default([]),
    /** Gera um código de barras interno (EAN-13 de uso da loja) para etiquetas. */
    gerarCodigoInterno: z.boolean().default(false),
  })
  .strict();
export type VariacaoEntrada = z.infer<typeof variacaoEntradaSchema>;

const fornecedorProdutoSchema = z
  .object({
    fornecedorId: idSchema,
    principal: z.boolean().default(false),
    /** Código do produto no catálogo do fornecedor, para facilitar o pedido. */
    codigoFornecedor: textoOpcional(60).default(null),
  })
  .strict();
export type FornecedorProdutoEntrada = z.infer<typeof fornecedorProdutoSchema>;

const listaFornecedores = z
  .array(fornecedorProdutoSchema)
  .max(20)
  .refine((fs) => fs.filter((f) => f.principal).length <= 1, {
    message: 'Marque no máximo um fornecedor principal',
  })
  .refine((fs) => new Set(fs.map((f) => f.fornecedorId)).size === fs.length, {
    message: 'Fornecedor repetido',
  });

const camposProduto = {
  nome: z.string().trim().min(2).max(120),
  categoriaId: idSchema,
  tipoId: idSchema.nullable(),
  /** Marca do ACESSÓRIO (não a do aparelho). */
  marcaId: idSchema.nullable(),
  materialId: idSchema.nullable(),
  descricao: textoOpcional(2000),
  /** Preço padrão das variações, em centavos. */
  precoVenda: precoSchema,
  ncm: opcionalVazio(ncmSchema),
};

export const criarProdutoSchema = z
  .object({
    ...camposProduto,
    tipoId: camposProduto.tipoId.default(null),
    marcaId: camposProduto.marcaId.default(null),
    materialId: camposProduto.materialId.default(null),
    descricao: camposProduto.descricao.default(null),
    ncm: camposProduto.ncm.default(null),
    fornecedores: listaFornecedores.default([]),
    variacoes: z.array(variacaoEntradaSchema).max(500).default([]),
  })
  .strict();
export type CriarProduto = z.infer<typeof criarProdutoSchema>;

export const atualizarProdutoSchema = z
  .object({ ...camposProduto, ativo: z.boolean(), fornecedores: listaFornecedores })
  .partial()
  .strict();
export type AtualizarProduto = z.infer<typeof atualizarProdutoSchema>;

export const criarVariacoesSchema = z
  .object({ variacoes: z.array(variacaoEntradaSchema).min(1).max(500) })
  .strict();
export type CriarVariacoes = z.infer<typeof criarVariacoesSchema>;

export const atualizarVariacaoSchema = z
  .object({
    sku: skuSchema,
    corId: idSchema.nullable(),
    complemento: textoOpcional(40),
    precoVenda: precoSchema.nullable(),
    ativo: z.boolean(),
    /** Substitui a lista inteira. */
    compatibilidades: listaCompatibilidades,
    /** Substitui a lista inteira (códigos internos já gerados podem ser mantidos na lista). */
    codigosBarras: listaCodigos,
  })
  .partial()
  .strict();
export type AtualizarVariacao = z.infer<typeof atualizarVariacaoSchema>;

const filtrosComuns = {
  /** Nome, SKU ou código de barras (no catálogo, também aparelho, cor, categoria…). */
  busca: z.string().trim().max(120).optional(),
  categoriaId: idSchema.optional(),
  tipoId: idSchema.optional(),
  marcaId: idSchema.optional(),
  materialId: idSchema.optional(),
  fornecedorId: idSchema.optional(),
  ativo: booleanoConsultaSchema.optional(),
};

export const filtroProdutosSchema = paginacaoSchema.extend(filtrosComuns);
export type FiltroProdutos = z.infer<typeof filtroProdutosSchema>;

/** Busca de catálogo: uma linha por SKU. */
export const filtroCatalogoSchema = paginacaoSchema.extend({
  ...filtrosComuns,
  corId: idSchema.optional(),
  /** Compatível com algum modelo desta marca (direto ou pelo conector). */
  marcaAparelhoId: idSchema.optional(),
  /** Compatível com este modelo (direto ou pelo conector do modelo). */
  modeloAparelhoId: idSchema.optional(),
  conectorId: idSchema.optional(),
  /**
   * Saldo na loja ativa: COM (> 0), SEM (≤ 0), NEGATIVO (< 0), BAIXO (> 0 e ≤ mínimo) ou
   * SEM_MINIMO (mínimo não definido na loja).
   */
  estoque: z.enum(['COM', 'SEM', 'NEGATIVO', 'BAIXO', 'SEM_MINIMO']).optional(),
});
export type FiltroCatalogo = z.infer<typeof filtroCatalogoSchema>;

/* ── Respostas ──────────────────────────────────────────────────────────── */

export interface Referencia {
  id: string;
  nome: string;
}

export interface CompatibilidadeDto {
  tipo: 'MODELO' | 'CONECTOR';
  /** Preenchidos quando tipo = MODELO. */
  modelo: Referencia | null;
  marca: Referencia | null;
  /** Preenchido quando tipo = CONECTOR. */
  conector: Referencia | null;
}

export const TIPOS_CODIGO_BARRAS = ['FABRICANTE', 'INTERNO'] as const;
export type TipoCodigoBarras = (typeof TIPOS_CODIGO_BARRAS)[number];

export interface CodigoBarrasDto {
  id: string;
  codigo: string;
  tipo: TipoCodigoBarras;
}

export interface VariacaoDto {
  id: string;
  sku: string;
  cor: (Referencia & { hex: string | null }) | null;
  complemento: string | null;
  /** Preço efetivo (o próprio ou, se vazio, o do produto), em centavos. */
  precoVenda: number;
  /** Preço próprio da variação; `null` = segue o preço do produto. */
  precoProprio: number | null;
  ativo: boolean;
  compatibilidades: CompatibilidadeDto[];
  codigosBarras: CodigoBarrasDto[];
  /** Saldo na loja ativa da sessão (`null` sem loja escolhida). */
  estoque: EstoqueResumoDto | null;
}

export interface FornecedorDoProdutoDto {
  fornecedor: Referencia;
  principal: boolean;
  codigoFornecedor: string | null;
}

export interface ProdutoDto {
  id: string;
  nome: string;
  categoria: Referencia & { exigeCompatibilidade: boolean; usaCor: boolean };
  tipo: Referencia | null;
  marca: Referencia | null;
  material: Referencia | null;
  descricao: string | null;
  precoVenda: number;
  ncm: string | null;
  ativo: boolean;
  fornecedores: FornecedorDoProdutoDto[];
  variacoes: VariacaoDto[];
  criadoEm: string;
}

export interface ProdutoResumoDto {
  id: string;
  nome: string;
  categoria: Referencia;
  tipo: Referencia | null;
  marca: Referencia | null;
  precoVenda: number;
  ativo: boolean;
  variacoes: { total: number; ativas: number };
  /** Faixa de preço das variações ativas; `null` sem variações ativas. */
  precoMinimo: number | null;
  precoMaximo: number | null;
  fornecedorPrincipal: Referencia | null;
}

/** Linha da busca de catálogo: um SKU com os dados do produto. */
export interface ItemCatalogoDto extends VariacaoDto {
  produto: {
    id: string;
    nome: string;
    categoria: Referencia;
    tipo: Referencia | null;
    marca: Referencia | null;
    material: Referencia | null;
    ativo: boolean;
  };
}
