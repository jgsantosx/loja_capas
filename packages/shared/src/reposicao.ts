import { z } from 'zod';
import { booleanoConsultaSchema, idSchema, type Pagina, paginacaoSchema } from './comum.js';
import { QUANTIDADE_MAXIMA, semRepetir, type VariacaoRefDto } from './estoque.js';

/*
 * Reposição (regras R1–R4 de docs/arquitetura.md). Tudo é calculado na consulta, a partir do
 * saldo e das vendas — não há alerta gravado, então o painel reflete cada movimentação.
 */

export const SITUACOES_REPOSICAO = ['SEM_ESTOQUE', 'BAIXO'] as const;
export type SituacaoReposicao = (typeof SITUACOES_REPOSICAO)[number];

export const ROTULOS_SITUACAO_REPOSICAO: Record<SituacaoReposicao, string> = {
  SEM_ESTOQUE: 'Sem estoque',
  BAIXO: 'Estoque baixo',
};

/**
 * Regra R2 para um SKU ativo: sem estoque (saldo ≤ 0) ou baixo (mínimo > 0 e saldo ≤ mínimo).
 * Máximo 0 quer dizer "esta loja não trabalha com o item": nunca vira alerta.
 */
export function situacaoReposicao(
  saldo: number,
  minimo: number | null,
  maximo: number | null = null,
): SituacaoReposicao | null {
  if (maximo === 0) return null;
  if (saldo <= 0) return 'SEM_ESTOQUE';
  if (minimo !== null && minimo > 0 && saldo <= minimo) return 'BAIXO';
  return null;
}

/** Dias usados na média: a janela configurada, ou menos para item que chegou há pouco (mín. 7). */
export const DIAS_MINIMOS_MEDIA = 7;

export function diasDaMedia(janela: number, diasDesdeAPrimeiraMovimentacao: number | null): number {
  if (diasDesdeAPrimeiraMovimentacao === null) return janela;
  return Math.min(janela, Math.max(DIAS_MINIMOS_MEDIA, diasDesdeAPrimeiraMovimentacao));
}

/** Como a sugestão foi calculada (regra R3), para a tela explicar. */
export const CRITERIOS_SUGESTAO = ['MAXIMO', 'VENDAS', 'MINIMO'] as const;
export type CriterioSugestao = (typeof CRITERIOS_SUGESTAO)[number];

export interface DadosSugestao {
  saldo: number;
  minimo: number | null;
  maximo: number | null;
  /** Unidades vendidas nos `dias` considerados (vendas canceladas não contam). */
  vendidos: number;
  dias: number;
}

/**
 * Regra R3. Quantidade a comprar:
 * - com máximo: `máximo − saldo`;
 * - sem máximo e com vendas: `média diária × dias de cobertura + mínimo − saldo`;
 * - sem máximo e sem vendas no período: `2 × mínimo − saldo`.
 * Saldo negativo conta como zero (não dá para ter menos que nada na prateleira). Arredonda
 * para cima e nunca sugere menos que zero. Conta só com inteiros: 7 vendas em 30 dias para
 * 30 dias de cobertura dá 7, não 8.
 */
export function sugestaoCompra(
  d: DadosSugestao,
  diasCobertura: number,
): { quantidade: number; criterio: CriterioSugestao } {
  const saldo = Math.max(0, d.saldo);
  const minimo = d.minimo ?? 0;
  if (d.maximo !== null) {
    return { quantidade: Math.max(0, d.maximo - saldo), criterio: 'MAXIMO' };
  }
  if (d.vendidos > 0) {
    const numerador = d.vendidos * diasCobertura + (minimo - saldo) * d.dias;
    return { quantidade: Math.max(0, Math.ceil(numerador / d.dias)), criterio: 'VENDAS' };
  }
  return { quantidade: Math.max(0, 2 * minimo - saldo), criterio: 'MINIMO' };
}

/** Venda média por dia, para exibir (duas casas). */
export function mediaDiaria(vendidos: number, dias: number): number {
  return Math.round((vendidos / dias) * 100) / 100;
}

/**
 * Regra R4: quantos dias o saldo ainda dura no ritmo de venda. 0 quando já acabou; `null`
 * quando não houve venda no período (não dá para prever).
 */
export function diasRestantes(saldo: number, vendidos: number, dias: number): number | null {
  if (saldo <= 0) return 0;
  if (vendidos <= 0) return null;
  return Math.floor((saldo * dias) / vendidos);
}

export interface ItemPrioridade {
  sku: string;
  diasRestantes: number | null;
  vendidos: number;
  dias: number;
}

/**
 * Ordem do painel (R4): menos dias de cobertura primeiro; sem previsão por último; no empate,
 * o que vende mais por dia; depois o SKU.
 */
export function compararPrioridade(a: ItemPrioridade, b: ItemPrioridade): number {
  if (a.diasRestantes !== b.diasRestantes) {
    if (a.diasRestantes === null) return 1;
    if (b.diasRestantes === null) return -1;
    return a.diasRestantes - b.diasRestantes;
  }
  const ritmo = b.vendidos * a.dias - a.vendidos * b.dias;
  if (ritmo !== 0) return ritmo;
  return a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0;
}

/* ── Validações ─────────────────────────────────────────────────────────── */

/** `NENHUM` = itens sem fornecedor conhecido. */
export const fornecedorReposicaoSchema = z.union([idSchema, z.literal('NENHUM')]);

export const filtroReposicaoSchema = paginacaoSchema.extend({
  situacao: z.enum(SITUACOES_REPOSICAO).optional(),
  fornecedorId: fornecedorReposicaoSchema.optional(),
  categoriaId: idSchema.optional(),
  modeloAparelhoId: idSchema.optional(),
  /** Nome, SKU, código de barras, aparelho… (a mesma busca da Consulta). */
  busca: z.string().trim().max(120).optional(),
  /** Só o que tem quantidade sugerida (> 0). */
  comSugestao: booleanoConsultaSchema.optional(),
});
export type FiltroReposicao = z.infer<typeof filtroReposicaoSchema>;

export const filtroListaCompraSchema = z.object({ fornecedorId: fornecedorReposicaoSchema });
export type FiltroListaCompra = z.infer<typeof filtroListaCompraSchema>;

const limiteSchema = z.number().int().min(0).max(QUANTIDADE_MAXIMA);

/** Regra R1: mínimo e máximo de vários SKUs da loja ativa de uma vez. `null` limpa o valor. */
export const itemMinimoMaximoSchema = z
  .object({
    variacaoId: idSchema,
    minimo: limiteSchema.nullable(),
    maximo: limiteSchema.nullable(),
  })
  .strict()
  .refine((i) => i.maximo === null || i.maximo >= (i.minimo ?? 0), {
    message: 'O máximo não pode ser menor que o mínimo',
    path: ['maximo'],
  });
export type ItemMinimoMaximo = z.infer<typeof itemMinimoMaximoSchema>;

export const LIMITE_EDICAO_EM_MASSA = 500;

export const atualizarMinimoMaximoSchema = z
  .object({
    itens: semRepetir(z.array(itemMinimoMaximoSchema).min(1).max(LIMITE_EDICAO_EM_MASSA)),
  })
  .strict();
export type AtualizarMinimoMaximo = z.infer<typeof atualizarMinimoMaximoSchema>;

/* ── Respostas ──────────────────────────────────────────────────────────── */

export interface FornecedorReposicaoRefDto {
  id: string;
  nome: string;
  telefone: string | null;
  whatsapp: string | null;
  email: string | null;
}

export interface ItemReposicaoDto {
  variacao: VariacaoRefDto;
  situacao: SituacaoReposicao;
  saldo: number;
  minimo: number | null;
  maximo: number | null;
  /** Unidades vendidas nos `diasMedia` dias (vendas finalizadas da loja). */
  vendidos: number;
  diasMedia: number;
  mediaDiaria: number;
  diasRestantes: number | null;
  sugestao: number;
  criterio: CriterioSugestao;
  /** Principal do produto; sem principal, o da última entrada do item na loja. */
  fornecedor: FornecedorReposicaoRefDto | null;
  codigoFornecedor: string | null;
  /** Soma dos saldos positivos nas outras lojas ativas da empresa. */
  saldoOutrasLojas: number;
  /** Último custo de entrada, em centavos. Só para gerente/admin. */
  ultimoCusto: number | null;
}

export interface ResumoReposicaoDto {
  semEstoque: number;
  baixo: number;
}

export interface ParametrosReposicaoDto {
  diasCobertura: number;
  janelaDias: number;
}

export interface ListaReposicaoDto extends Pagina<ItemReposicaoDto> {
  /** Contagem com os filtros aplicados, menos o de situação (para as abas). */
  resumo: ResumoReposicaoDto;
  parametros: ParametrosReposicaoDto;
}

export interface GrupoFornecedorReposicaoDto {
  fornecedor: FornecedorReposicaoRefDto | null;
  /** Itens com quantidade sugerida. */
  itens: number;
  unidades: number;
  /** Pelo último custo dos itens que têm custo; `null` para quem não vê custo. */
  valorEstimado: number | null;
  itensSemCusto: number;
}

export interface ListaCompraDto {
  fornecedor: FornecedorReposicaoRefDto | null;
  itens: ItemReposicaoDto[];
  parametros: ParametrosReposicaoDto;
}

/* ── Lista de compra (texto para mandar ao fornecedor) ─────────────────── */

export interface LinhaPedido {
  quantidade: number;
  descricao: string;
  sku: string;
  codigoFornecedor: string | null;
}

/** "Pedido — Fornecedor\n\n10 × Capinha … (cód. ABC; SKU CAP-1)\n\nTotal: 10 unidades" */
export function textoPedido(fornecedor: string | null, linhas: LinhaPedido[]): string {
  const validas = linhas.filter((l) => l.quantidade > 0);
  const unidades = validas.reduce((s, l) => s + l.quantidade, 0);
  const corpo = validas.map((l) => {
    const codigo = l.codigoFornecedor ? `cód. ${l.codigoFornecedor}; ` : '';
    return `${l.quantidade} × ${l.descricao} (${codigo}SKU ${l.sku})`;
  });
  return [
    fornecedor ? `Pedido — ${fornecedor}` : 'Pedido',
    '',
    ...corpo,
    '',
    `Total: ${unidades} ${unidades === 1 ? 'unidade' : 'unidades'} em ${validas.length} ${validas.length === 1 ? 'item' : 'itens'}`,
  ].join('\n');
}
