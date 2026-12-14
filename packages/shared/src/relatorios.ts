import { z } from 'zod';
import { idSchema, type Pagina, paginacaoSchema } from './comum.js';
import type { MotivoSaida, VariacaoRefDto } from './estoque.js';
import { ROTULOS_MOTIVO_SAIDA } from './estoque.js';
import type { Referencia } from './produtos.js';

/*
 * Relatórios (Fase 6). Tudo é calculado na consulta, a partir do histórico gravado (vendas,
 * itens, movimentações e documentos). Duas visões, de propósito:
 * - resultados (vendas, lucro, perdas, compras): só documentos que continuam valendo — venda ou
 *   saída cancelada não conta, como no fechamento do caixa;
 * - movimento do estoque: cada movimentação na data em que aconteceu, inclusive os
 *   cancelamentos, de modo que saldo inicial + movimento = saldo final.
 * Valores em centavos; o custo de cada linha (item vendido, movimentação) é arredondado para o
 * centavo antes de somar, então qualquer agrupamento soma o mesmo total.
 */

/* ── Período ──────────────────────────────────────────────────────────────── */

/** Maior período de um relatório. */
export const LIMITE_PERIODO_DIAS = 731;
/** Maior período agrupado por dia (uma linha por dia). */
export const LIMITE_PERIODO_DIARIO = 366;

const DIA_MS = 86_400_000;

const emUtc = (data: string) => Date.parse(`${data}T00:00:00Z`);
const paraData = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Dias de `de` até `ate` ("2026-12-01" → "2026-12-11" = 10). */
export function diasEntre(de: string, ate: string): number {
  return Math.round((emUtc(ate) - emUtc(de)) / DIA_MS);
}

export function somarDias(data: string, dias: number): string {
  return paraData(emUtc(data) + dias * DIA_MS);
}

export const AGRUPAMENTOS = ['DIA', 'SEMANA', 'MES'] as const;
export type Agrupamento = (typeof AGRUPAMENTOS)[number];

export const ROTULOS_AGRUPAMENTO: Record<Agrupamento, string> = {
  DIA: 'Por dia',
  SEMANA: 'Por semana',
  MES: 'Por mês',
};

/** Primeiro dia do grupo que contém a data (semana começa na segunda, como no PostgreSQL). */
export function inicioDoGrupo(data: string, agrupar: Agrupamento): string {
  if (agrupar === 'DIA') return data;
  if (agrupar === 'MES') return `${data.slice(0, 8)}01`;
  const diaDaSemana = new Date(emUtc(data)).getUTCDay(); // 0 = domingo
  return somarDias(data, -((diaDaSemana + 6) % 7));
}

/** Último dia do grupo que começa em `inicio`. */
export function fimDoGrupo(inicio: string, agrupar: Agrupamento): string {
  if (agrupar === 'DIA') return inicio;
  if (agrupar === 'SEMANA') return somarDias(inicio, 6);
  const [ano, mes] = inicio.split('-').map(Number) as [number, number];
  return paraData(Date.UTC(ano, mes, 0)); // dia 0 do mês seguinte = último deste
}

/** Agrupamento que deixa a tabela com um tamanho razoável para o período. */
export function agrupamentoSugerido(de: string, ate: string): Agrupamento {
  const dias = diasEntre(de, ate) + 1;
  if (dias <= 31) return 'DIA';
  if (dias <= 120) return 'SEMANA';
  return 'MES';
}

const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

/** "11/12/2026" */
export function formatarData(data: string): string {
  const [ano, mes, dia] = data.split('-');
  return `${dia}/${mes}/${ano}`;
}

const diaMes = (data: string) => formatarData(data).slice(0, 5);

/** "sex 11/12", "07/12 a 13/12", "dezembro/2026" (o mês incompleto mostra os dias). */
export function rotuloGrupo(inicio: string, fim: string, agrupar: Agrupamento): string {
  if (agrupar === 'DIA')
    return `${DIAS_SEMANA[new Date(emUtc(inicio)).getUTCDay()]} ${diaMes(inicio)}`;
  const mesInteiro =
    agrupar === 'MES' && inicio.endsWith('-01') && fim === fimDoGrupo(inicio, 'MES');
  if (mesInteiro) return `${MESES[Number(inicio.slice(5, 7)) - 1]}/${inicio.slice(0, 4)}`;
  return inicio === fim ? diaMes(inicio) : `${diaMes(inicio)} a ${diaMes(fim)}`;
}

export const PERIODOS_PREDEFINIDOS = [
  'HOJE',
  'ULTIMOS_7',
  'ULTIMOS_30',
  'ESTE_MES',
  'MES_PASSADO',
  'ULTIMOS_90',
  'ESTE_ANO',
] as const;
export type PeriodoPredefinido = (typeof PERIODOS_PREDEFINIDOS)[number];

export const ROTULOS_PERIODO: Record<PeriodoPredefinido, string> = {
  HOJE: 'Hoje',
  ULTIMOS_7: 'Últimos 7 dias',
  ULTIMOS_30: 'Últimos 30 dias',
  ESTE_MES: 'Este mês',
  MES_PASSADO: 'Mês passado',
  ULTIMOS_90: 'Últimos 90 dias',
  ESTE_ANO: 'Este ano',
};

export interface Periodo {
  de: string;
  ate: string;
}

/** As datas de um período predefinido, contando a partir de `hoje` ("2026-12-11"). */
export function periodoPredefinido(chave: PeriodoPredefinido, hoje: string): Periodo {
  switch (chave) {
    case 'HOJE':
      return { de: hoje, ate: hoje };
    case 'ULTIMOS_7':
      return { de: somarDias(hoje, -6), ate: hoje };
    case 'ULTIMOS_30':
      return { de: somarDias(hoje, -29), ate: hoje };
    case 'ULTIMOS_90':
      return { de: somarDias(hoje, -89), ate: hoje };
    case 'ESTE_MES':
      return { de: inicioDoGrupo(hoje, 'MES'), ate: hoje };
    case 'MES_PASSADO': {
      const de = inicioDoGrupo(somarDias(inicioDoGrupo(hoje, 'MES'), -1), 'MES');
      return { de, ate: fimDoGrupo(de, 'MES') };
    }
    case 'ESTE_ANO':
      return { de: `${hoje.slice(0, 4)}-01-01`, ate: hoje };
  }
}

/* ── Filtros ──────────────────────────────────────────────────────────────── */

/** Filtros de itens comuns a todos os relatórios (os mesmos do catálogo). */
const filtroItens = {
  categoriaId: idSchema.optional(),
  tipoId: idSchema.optional(),
  /** Marca do acessório. */
  marcaId: idSchema.optional(),
  marcaAparelhoId: idSchema.optional(),
  modeloAparelhoId: idSchema.optional(),
};

export type FiltroItensRelatorio = {
  [K in keyof typeof filtroItens]?: string;
};

const periodoSchema = {
  /** Dias no fuso da empresa (inclusive). */
  de: z.iso.date(),
  ate: z.iso.date(),
};

function conferirPeriodo(
  v: Periodo,
  ctx: z.RefinementCtx,
  limite: number,
  mensagemLimite = `Escolha um período de até ${limite} dias.`,
) {
  const dias = diasEntre(v.de, v.ate);
  if (dias < 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['ate'],
      message: 'A data final não pode ser anterior à inicial.',
    });
  } else if (dias + 1 > limite) {
    ctx.addIssue({ code: 'custom', path: ['de'], message: mensagemLimite });
  }
}

export const filtroRelatorioSchema = z
  .object({ ...periodoSchema, ...filtroItens })
  .superRefine((v, ctx) => conferirPeriodo(v, ctx, LIMITE_PERIODO_DIAS));
export type FiltroRelatorio = z.infer<typeof filtroRelatorioSchema>;

export const filtroVendasPeriodoSchema = z
  .object({ ...periodoSchema, ...filtroItens, agrupar: z.enum(AGRUPAMENTOS).default('DIA') })
  .superRefine((v, ctx) =>
    v.agrupar === 'DIA'
      ? conferirPeriodo(
          v,
          ctx,
          LIMITE_PERIODO_DIARIO,
          `Por dia, escolha um período de até ${LIMITE_PERIODO_DIARIO} dias (ou agrupe por semana ou mês).`,
        )
      : conferirPeriodo(v, ctx, LIMITE_PERIODO_DIAS),
  );
export type FiltroVendasPeriodo = z.infer<typeof filtroVendasPeriodoSchema>;

export const ORDENS_RANKING = [
  'VENDIDOS',
  'FATURAMENTO',
  'LUCRO',
  'SAIDA_TOTAL',
  'PERDAS',
] as const;
export type OrdemRanking = (typeof ORDENS_RANKING)[number];

export const ROTULOS_ORDEM_RANKING: Record<OrdemRanking, string> = {
  VENDIDOS: 'Mais vendidos',
  FATURAMENTO: 'Maior faturamento',
  LUCRO: 'Maior lucro bruto',
  SAIDA_TOTAL: 'Maior saída',
  PERDAS: 'Mais perdas',
};

export const AGRUPAMENTOS_RANKING = ['SKU', 'PRODUTO'] as const;
export type AgrupamentoRanking = (typeof AGRUPAMENTOS_RANKING)[number];

export const filtroRankingSchema = paginacaoSchema
  .extend({
    ...periodoSchema,
    ...filtroItens,
    ordem: z.enum(ORDENS_RANKING).default('VENDIDOS'),
    agrupar: z.enum(AGRUPAMENTOS_RANKING).default('SKU'),
  })
  .superRefine((v, ctx) => conferirPeriodo(v, ctx, LIMITE_PERIODO_DIAS));
export type FiltroRanking = z.infer<typeof filtroRankingSchema>;

/** Prazos oferecidos na tela de estoque parado. */
export const DIAS_PARADO_OPCOES = [30, 60, 90, 180] as const;
export const DIAS_PARADO_PADRAO = 60;

/** Grupo do estoque parado: um modelo, um conector ou "sem aparelho". */
export const TIPOS_APARELHO_RELATORIO = ['MODELO', 'CONECTOR', 'NENHUM'] as const;
export type TipoAparelhoRelatorio = (typeof TIPOS_APARELHO_RELATORIO)[number];

/** "MODELO:<id>", "CONECTOR:<id>" ou "NENHUM". */
export const chaveAparelhoSchema = z.union([
  z.literal('NENHUM'),
  z
    .string()
    .regex(/^(MODELO|CONECTOR):/, 'Aparelho inválido')
    .refine((v) => idSchema.safeParse(v.slice(v.indexOf(':') + 1)).success, 'Aparelho inválido'),
]);

export const filtroEstoqueParadoSchema = paginacaoSchema.extend({
  ...filtroItens,
  /** Sem venda há pelo menos tantos dias. */
  dias: z.coerce.number().int().min(7).max(730).default(DIAS_PARADO_PADRAO),
  /** Só os itens deste grupo (a lista de itens; os grupos vêm sempre todos). */
  aparelho: chaveAparelhoSchema.optional(),
});
export type FiltroEstoqueParado = z.infer<typeof filtroEstoqueParadoSchema>;

/* ── Contas ───────────────────────────────────────────────────────────────── */

/** Margem sobre o faturamento, em % com uma casa (decisão 4); `null` sem faturamento. */
export function margemPct(lucro: number, faturamento: number): number | null {
  return faturamento > 0 ? Math.round((lucro * 1000) / faturamento) / 10 : null;
}

/** Valor médio por venda, em centavos. */
export function ticketMedio(faturamento: number, vendas: number): number | null {
  return vendas > 0 ? Math.round(faturamento / vendas) : null;
}

/* ── Respostas ────────────────────────────────────────────────────────────── */

/**
 * Vendas finalizadas (as canceladas não contam), somadas pelos itens, menos as devoluções do
 * período (regra D7: a devolução conta na data em que foi feita).
 */
export interface TotaisVendasDto {
  /** Vendas com ao menos um item do filtro. */
  vendas: number;
  /** Unidades vendidas menos as devolvidas. */
  unidades: number;
  /** Quantidade × preço de tabela, antes dos descontos. */
  bruto: number;
  descontos: number;
  /** Valor devolvido aos clientes (vale ou dinheiro) no período. */
  devolucoes: number;
  unidadesDevolvidas: number;
  /** O que ficou: bruto − descontos − devoluções. */
  faturamento: number;
  /** Custo das mercadorias vendidas, menos o dos itens devolvidos. */
  custo: number;
  lucroBruto: number;
  /** Unidades vendidas com custo zero (entraram sem custo): o lucro delas está superestimado. */
  unidadesSemCusto: number;
}

export interface QuantidadeCustoDto {
  unidades: number;
  /** Custo das unidades, em centavos. */
  custo: number;
}

/**
 * Perdas do período: saídas por avaria e por perda, itens devolvidos com defeito e faltas
 * encontradas no inventário.
 */
export interface PerdasDto {
  avaria: QuantidadeCustoDto;
  perda: QuantidadeCustoDto;
  devolucoesDefeito: QuantidadeCustoDto;
  faltasInventario: QuantidadeCustoDto;
  total: QuantidadeCustoDto;
  /** Sobras do inventário (não descontadas das perdas; mostradas ao lado). */
  sobrasInventario: QuantidadeCustoDto;
}

export interface EstoqueAgoraDto {
  /** Produtos e SKUs ativos no catálogo da empresa (com os filtros). */
  produtos: number;
  skus: number;
  /** Na loja ativa: SKUs com saldo, unidades e valores (saldo negativo conta como zero). */
  skusComSaldo: number;
  unidades: number;
  valorCusto: number;
  valorVenda: number;
  /** SKUs com saldo e custo zero (o valor de custo está subestimado). */
  skusSemCusto: number;
  /** SKUs com saldo negativo e a soma deles (negativa): ficam fora das unidades e valores. */
  skusNegativos: number;
  unidadesNegativas: number;
  /** Regra R2, como no painel de reposição. */
  semEstoque: number;
  baixo: number;
}

export interface ResumoRelatorioDto {
  periodo: Periodo;
  vendas: TotaisVendasDto & { canceladas: number; valorCancelado: number };
  perdas: PerdasDto;
  estoque: EstoqueAgoraDto;
}

export interface GrupoVendasDto extends TotaisVendasDto {
  /** Dias do grupo dentro do período (a primeira e a última semana podem ser parciais). */
  inicio: string;
  fim: string;
}

export interface VendasPorCategoriaDto extends TotaisVendasDto {
  categoria: Referencia;
}

export interface VendasPeriodoDto {
  agrupar: Agrupamento;
  grupos: GrupoVendasDto[];
  total: TotaisVendasDto;
  porCategoria: VendasPorCategoriaDto[];
}

export interface LinhaRankingDto {
  /** Com `agrupar=SKU`; agrupado por produto, `null`. */
  variacao: VariacaoRefDto | null;
  produto: Referencia;
  /** SKUs do produto que entraram na conta (1 quando agrupado por SKU). */
  skus: number;
  vendidos: number;
  faturamento: number;
  custo: number;
  lucroBruto: number;
  /** Saídas que não são venda (avaria, perda, uso interno, brinde, devolução…). */
  saidasManuais: number;
  /** Vendidos + saídas manuais. */
  saidaTotal: number;
  /** Avaria + perda + faltas no inventário. */
  perdas: number;
  /** Saldo atual na loja. */
  saldo: number;
}

export type RankingDto = Pagina<LinhaRankingDto>;

export interface AparelhoRelatorioDto {
  chave: string;
  tipo: TipoAparelhoRelatorio;
  /** "iPhone 13", "USB-C (conector)", "Sem aparelho (universal)" */
  nome: string;
  /** Marca do aparelho, quando é um modelo. */
  marca: string | null;
}

export interface ValoresParadoDto {
  skus: number;
  unidades: number;
  valorCusto: number;
  valorVenda: number;
}

export interface GrupoParadoDto extends ValoresParadoDto {
  aparelho: AparelhoRelatorioDto;
  /** O item parado há mais tempo no grupo. */
  maiorDiasParado: number;
}

export interface ItemParadoDto {
  variacao: VariacaoRefDto;
  ativo: boolean;
  saldo: number;
  valorCusto: number;
  valorVenda: number;
  /** Última venda na loja; `null` = nunca vendeu aqui. */
  ultimaVenda: string | null;
  /** Dias desde a última venda (ou, se nunca vendeu, desde que chegou na loja). */
  diasParado: number;
}

export interface EstoqueParadoDto extends Pagina<ItemParadoDto> {
  dias: number;
  /** Cada SKU conta uma vez (nos grupos, um item que serve em vários aparelhos aparece em cada). */
  totais: ValoresParadoDto;
  grupos: GrupoParadoDto[];
}

/** Linhas do movimento do estoque. */
export const TIPOS_LINHA_MOVIMENTO = [
  'ENTRADA',
  'ENTRADA_CANCELADA',
  'VENDA',
  'VENDA_CANCELADA',
  'DEVOLUCAO',
  'DEVOLUCAO_CANCELADA',
  'SAIDA',
  'SAIDA_CANCELADA',
  'INVENTARIO_SOBRA',
  'INVENTARIO_FALTA',
  'IMPORTACAO',
] as const;
export type TipoLinhaMovimento = (typeof TIPOS_LINHA_MOVIMENTO)[number];

export interface LinhaMovimentoDto {
  tipo: TipoLinhaMovimento;
  /** Só nas saídas. */
  motivo: MotivoSaida | null;
  /** Com sinal: positivo entrou, negativo saiu. */
  unidades: number;
  /** Custo das unidades, com o mesmo sinal, em centavos. */
  custo: number;
}

export interface ComprasFornecedorDto {
  fornecedor: Referencia | null;
  entradas: number;
  unidades: number;
  valor: number;
}

export interface MovimentoEstoqueDto {
  periodo: Periodo;
  saldoInicial: number;
  linhas: LinhaMovimentoDto[];
  saldoFinal: number;
  /** Entradas confirmadas no período (as canceladas não contam). */
  comprasPorFornecedor: ComprasFornecedorDto[];
}

const ROTULOS_LINHA: Record<TipoLinhaMovimento, string> = {
  ENTRADA: 'Entradas',
  ENTRADA_CANCELADA: 'Entradas canceladas',
  VENDA: 'Vendas',
  VENDA_CANCELADA: 'Vendas canceladas (voltaram ao estoque)',
  DEVOLUCAO: 'Devoluções de clientes (voltaram ao estoque)',
  DEVOLUCAO_CANCELADA: 'Devoluções canceladas',
  SAIDA: 'Saídas',
  SAIDA_CANCELADA: 'Saídas canceladas (voltaram ao estoque)',
  INVENTARIO_SOBRA: 'Inventário: sobras',
  INVENTARIO_FALTA: 'Inventário: faltas',
  IMPORTACAO: 'Carga por planilha',
};

export function rotuloLinhaMovimento(l: Pick<LinhaMovimentoDto, 'tipo' | 'motivo'>): string {
  return l.tipo === 'SAIDA' && l.motivo
    ? `Saídas: ${ROTULOS_MOTIVO_SAIDA[l.motivo].toLowerCase()}`
    : ROTULOS_LINHA[l.tipo];
}

/** Ordem das linhas na tela (entradas, vendas, saídas, inventário). */
export function compararLinhasMovimento(a: LinhaMovimentoDto, b: LinhaMovimentoDto): number {
  const ordem = (l: LinhaMovimentoDto) => TIPOS_LINHA_MOVIMENTO.indexOf(l.tipo);
  const motivo = (l: LinhaMovimentoDto) =>
    l.motivo ? Object.keys(ROTULOS_MOTIVO_SAIDA).indexOf(l.motivo) : -1;
  return ordem(a) - ordem(b) || motivo(a) - motivo(b);
}
