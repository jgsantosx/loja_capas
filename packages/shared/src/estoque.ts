import { z } from 'zod';
import { idSchema, paginacaoSchema } from './comum.js';
import { precoSchema } from './precos.js';
import type { Referencia } from './produtos.js';
import { textoOpcional } from './texto.js';

/*
 * Estoque (Fase 3). Quantidades inteiras; custos em centavos. O custo médio tem 4 casas
 * decimais (ex.: 1234.5678 centavos) porque é uma média.
 */

export const QUANTIDADE_MAXIMA = 100_000;
const quantidadeSchema = z.number().int().min(1).max(QUANTIDADE_MAXIMA);
const contagemSchema = z.number().int().min(0).max(QUANTIDADE_MAXIMA);
const dataSchema = z.iso.date();

/** Tipo da movimentação no extrato. */
export const TIPOS_MOVIMENTACAO = [
  'ENTRADA',
  'SAIDA',
  'AJUSTE',
  'ESTORNO',
  'VENDA',
  'DEVOLUCAO',
] as const;
export type TipoMovimentacao = (typeof TIPOS_MOVIMENTACAO)[number];

/** Documento que gerou a movimentação. */
export const ORIGENS_MOVIMENTACAO = [
  'ENTRADA',
  'SAIDA',
  'INVENTARIO',
  'VENDA',
  'DEVOLUCAO',
] as const;
export type OrigemMovimentacao = (typeof ORIGENS_MOVIMENTACAO)[number];

export const MOTIVOS_SAIDA = [
  'AVARIA',
  'PERDA',
  'USO_INTERNO',
  'BRINDE',
  'DEVOLUCAO_FORNECEDOR',
  'OUTRO',
] as const;
export type MotivoSaida = (typeof MOTIVOS_SAIDA)[number];

export const ROTULOS_MOTIVO_SAIDA: Record<MotivoSaida, string> = {
  AVARIA: 'Avaria / defeito',
  PERDA: 'Perda / extravio',
  USO_INTERNO: 'Uso interno',
  BRINDE: 'Brinde',
  DEVOLUCAO_FORNECEDOR: 'Devolução ao fornecedor',
  OUTRO: 'Outro',
};

export const STATUS_DOCUMENTO = ['CONFIRMADA', 'CANCELADA'] as const;
export type StatusDocumento = (typeof STATUS_DOCUMENTO)[number];

export const STATUS_INVENTARIO = ['ABERTO', 'FINALIZADO', 'CANCELADO'] as const;
export type StatusInventario = (typeof STATUS_INVENTARIO)[number];

export const ORIGENS_INVENTARIO = ['MANUAL', 'IMPORTACAO'] as const;
export type OrigemInventario = (typeof ORIGENS_INVENTARIO)[number];

/** Lista sem o mesmo SKU duas vezes (o SKU repetido costuma ser erro de digitação). */
export function semRepetir<T extends { variacaoId: string }>(itens: z.ZodType<T[]>) {
  return itens.superRefine((lista, ctx) => {
    const vistos = new Set<string>();
    lista.forEach((item, i) => {
      if (vistos.has(item.variacaoId)) {
        ctx.addIssue({
          code: 'custom',
          path: [i, 'variacaoId'],
          message: 'Item repetido: junte as quantidades numa linha só',
        });
      }
      vistos.add(item.variacaoId);
    });
  });
}

/* ── Entradas ───────────────────────────────────────────────────────────── */

export const itemEntradaSchema = z
  .object({
    variacaoId: idSchema,
    quantidade: quantidadeSchema,
    /** Custo de UMA unidade, em centavos. */
    custoUnitario: precoSchema,
  })
  .strict();

export const criarEntradaSchema = z
  .object({
    fornecedorId: idSchema.nullable().default(null),
    numeroNf: textoOpcional(20).default(null),
    dataDocumento: dataSchema.nullable().default(null),
    observacao: textoOpcional(500).default(null),
    itens: semRepetir(z.array(itemEntradaSchema).min(1).max(500)),
  })
  .strict();
export type CriarEntrada = z.infer<typeof criarEntradaSchema>;

/* ── Saídas ─────────────────────────────────────────────────────────────── */

export const itemSaidaSchema = z
  .object({ variacaoId: idSchema, quantidade: quantidadeSchema })
  .strict();

export const criarSaidaSchema = z
  .object({
    motivo: z.enum(MOTIVOS_SAIDA),
    fornecedorId: idSchema.nullable().default(null),
    observacao: textoOpcional(500).default(null),
    /** Deixa o saldo ficar negativo (exige estoque.autorizar_negativo — regra E4). */
    autorizarNegativo: z.boolean().default(false),
    itens: semRepetir(z.array(itemSaidaSchema).min(1).max(500)),
  })
  .strict()
  .refine((s) => s.motivo !== 'DEVOLUCAO_FORNECEDOR' || s.fornecedorId !== null, {
    path: ['fornecedorId'],
    message: 'Informe o fornecedor da devolução',
  });
export type CriarSaida = z.infer<typeof criarSaidaSchema>;

/** Cancelamento de entrada ou saída: gera estornos (regra E7). */
export const cancelarDocumentoSchema = z
  .object({
    motivo: z.string().trim().min(3).max(300),
    autorizarNegativo: z.boolean().default(false),
  })
  .strict();
export type CancelarDocumento = z.infer<typeof cancelarDocumentoSchema>;

export const filtroDocumentosSchema = paginacaoSchema.extend({
  status: z.enum(STATUS_DOCUMENTO).optional(),
  fornecedorId: idSchema.optional(),
  motivo: z.enum(MOTIVOS_SAIDA).optional(),
  /** Documentos que contêm este SKU. */
  variacaoId: idSchema.optional(),
});
export type FiltroDocumentos = z.infer<typeof filtroDocumentosSchema>;

/* ── Inventário ─────────────────────────────────────────────────────────── */

export const criarInventarioSchema = z
  .object({ descricao: textoOpcional(120).default(null) })
  .strict();
export type CriarInventario = z.infer<typeof criarInventarioSchema>;

export const itemContagemSchema = z
  .object({
    variacaoId: idSchema,
    quantidade: contagemSchema,
    /**
     * Custo de uma unidade, quando conhecido (carga inicial). Se a contagem achar unidades a
     * mais, elas entram por este custo; sem ele, pelo custo médio atual.
     */
    custoUnitario: precoSchema.nullable().optional(),
  })
  .strict();

export const contarItensSchema = z
  .object({
    /** DEFINIR troca a quantidade contada; SOMAR acrescenta (leitor de código de barras). */
    modo: z.enum(['DEFINIR', 'SOMAR']).default('DEFINIR'),
    itens: semRepetir(z.array(itemContagemSchema).min(1).max(1000)),
  })
  .strict();
export type ContarItens = z.infer<typeof contarItensSchema>;

export const filtroInventariosSchema = paginacaoSchema.extend({
  status: z.enum(STATUS_INVENTARIO).optional(),
});
export type FiltroInventarios = z.infer<typeof filtroInventariosSchema>;

/* ── Saldo e extrato ────────────────────────────────────────────────────── */

export const atualizarEstoqueSchema = z
  .object({
    minimo: contagemSchema.nullable(),
    maximo: contagemSchema.nullable(),
    localizacao: textoOpcional(40),
  })
  .partial()
  .strict();
export type AtualizarEstoque = z.infer<typeof atualizarEstoqueSchema>;

export const filtroMovimentacoesSchema = paginacaoSchema;
export type FiltroMovimentacoes = z.infer<typeof filtroMovimentacoesSchema>;

/* ── Respostas ──────────────────────────────────────────────────────────── */

/** SKU resumido para listas de itens de documentos. */
export interface VariacaoRefDto {
  id: string;
  sku: string;
  produtoId: string;
  /** "Capinha Anti Impacto · Preto · iPhone 13" */
  descricao: string;
}

/** Saldo do SKU na loja ativa (vem junto com o item do catálogo). */
export interface EstoqueResumoDto {
  quantidade: number;
  /** Mínimo e máximo da loja ativa (regra R1); `null` = não definido. */
  minimo: number | null;
  maximo: number | null;
  localizacao: string | null;
  /** Só para quem movimenta estoque (gerente/admin). */
  custoMedio: number | null;
}

export interface SaldoLojaDto {
  loja: { id: string; nome: string; codigo: string };
  quantidade: number;
  minimo: number | null;
  maximo: number | null;
  localizacao: string | null;
  custoMedio: number | null;
  ultimoCusto: number | null;
}

export interface UsuarioRefDto {
  id: string;
  nome: string;
}

export interface MovimentacaoDto {
  id: string;
  tipo: TipoMovimentacao;
  quantidade: number;
  saldoApos: number;
  /** Só para quem movimenta estoque. */
  custoUnitario: number | null;
  custoMedioApos: number | null;
  origem: { tipo: OrigemMovimentacao; id: string; numero: number; descricao: string };
  /** Movimentação que esta estorna. */
  estornaId: string | null;
  estornada: boolean;
  usuario: UsuarioRefDto | null;
  autorizadoPor: UsuarioRefDto | null;
  ocorridoEm: string;
}

export interface CancelamentoDto {
  por: UsuarioRefDto;
  em: string;
  motivo: string;
}

export interface ItemEntradaDto {
  id: string;
  variacao: VariacaoRefDto;
  quantidade: number;
  /** Custo da nota (só para quem movimenta estoque; o vendedor recebe null). */
  custoUnitario: number | null;
  /** Quantidade × custo (só para quem movimenta estoque). */
  total: number | null;
}

export interface EntradaResumoDto {
  id: string;
  numero: number;
  status: StatusDocumento;
  fornecedor: Referencia | null;
  numeroNf: string | null;
  dataDocumento: string | null;
  quantidadeItens: number;
  quantidadeUnidades: number;
  /** Soma de quantidade × custo (só para quem movimenta estoque; o vendedor recebe null). */
  valorTotal: number | null;
  criadoPor: UsuarioRefDto;
  criadoEm: string;
}

export interface EntradaDto extends EntradaResumoDto {
  observacao: string | null;
  itens: ItemEntradaDto[];
  cancelamento: CancelamentoDto | null;
}

export interface ItemSaidaDto {
  id: string;
  variacao: VariacaoRefDto;
  quantidade: number;
  /** Custo médio na hora da saída (só para quem movimenta estoque). */
  custoUnitario: number | null;
}

export interface SaidaResumoDto {
  id: string;
  numero: number;
  status: StatusDocumento;
  motivo: MotivoSaida;
  fornecedor: Referencia | null;
  quantidadeItens: number;
  quantidadeUnidades: number;
  criadoPor: UsuarioRefDto;
  criadoEm: string;
}

export interface SaidaDto extends SaidaResumoDto {
  observacao: string | null;
  itens: ItemSaidaDto[];
  /** Quem liberou saldo negativo, se foi preciso. */
  autorizadoPor: UsuarioRefDto | null;
  cancelamento: CancelamentoDto | null;
}

export interface ItemInventarioDto {
  variacao: VariacaoRefDto;
  quantidadeContada: number;
  /** Aberto: saldo atual. Finalizado: saldo no momento da finalização. */
  quantidadeSistema: number;
  diferenca: number;
  custoUnitario: number | null;
}

export interface InventarioResumoDto {
  id: string;
  numero: number;
  descricao: string | null;
  origem: OrigemInventario;
  status: StatusInventario;
  quantidadeItens: number;
  criadoPor: UsuarioRefDto;
  criadoEm: string;
  finalizadoEm: string | null;
}

export interface InventarioDto extends InventarioResumoDto {
  itens: ItemInventarioDto[];
  /** Itens com diferença entre o contado e o sistema. */
  itensComDiferenca: number;
  finalizadoPor: UsuarioRefDto | null;
}

export interface DivergenciaDto {
  loja: { id: string; nome: string };
  variacao: VariacaoRefDto;
  saldo: number;
  somaMovimentacoes: number;
  ultimoSaldoApos: number | null;
}

export interface ConferenciaDto {
  verificadoEm: string;
  saldosVerificados: number;
  divergencias: DivergenciaDto[];
}
