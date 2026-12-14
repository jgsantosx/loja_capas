import { z } from 'zod';
import {
  booleanoConsultaSchema,
  emailSchema,
  idSchema,
  type Pagina,
  paginacaoSchema,
} from './comum.js';
import {
  type CancelamentoDto,
  semRepetir,
  type UsuarioRefDto,
  type VariacaoRefDto,
} from './estoque.js';
import type { Permissao } from './permissoes.js';
import { formatarPreco, PRECO_MAXIMO, precoSchema } from './precos.js';
import { textoOpcional } from './texto.js';

/*
 * Vendas (Fase 4). Regras V1–V7 de docs/arquitetura.md. Valores em centavos.
 *
 * Por item: bruto = quantidade × preço; total = bruto − desconto do item − parte do desconto
 * geral (rateio). Na venda: subtotal = soma dos brutos; total = subtotal − descontos.
 */

/* ── Formas de pagamento ────────────────────────────────────────────────── */

export const TIPOS_PAGAMENTO = ['DINHEIRO', 'PIX', 'DEBITO', 'CREDITO', 'OUTROS'] as const;
export type TipoPagamento = (typeof TIPOS_PAGAMENTO)[number];

export const ROTULOS_TIPO_PAGAMENTO: Record<TipoPagamento, string> = {
  DINHEIRO: 'Dinheiro',
  PIX: 'Pix',
  DEBITO: 'Cartão de débito',
  CREDITO: 'Cartão de crédito',
  OUTROS: 'Outros',
};

export const PARCELAS_MAXIMAS = 24;

export const criarFormaPagamentoSchema = z
  .object({ nome: z.string().trim().min(2).max(40), tipo: z.enum(TIPOS_PAGAMENTO) })
  .strict();
export type CriarFormaPagamento = z.infer<typeof criarFormaPagamentoSchema>;

/** O tipo não muda depois de criado: ele define as regras (troco, parcelas) das vendas já feitas. */
export const atualizarFormaPagamentoSchema = z
  .object({ nome: z.string().trim().min(2).max(40), ativo: z.boolean() })
  .partial()
  .strict();
export type AtualizarFormaPagamento = z.infer<typeof atualizarFormaPagamentoSchema>;

export const filtroFormasPagamentoSchema = z.object({ ativo: booleanoConsultaSchema.optional() });
export type FiltroFormasPagamento = z.infer<typeof filtroFormasPagamentoSchema>;

export interface FormaPagamentoDto {
  id: string;
  nome: string;
  tipo: TipoPagamento;
  ativo: boolean;
}

/* ── Cálculo da venda (regras puras, usadas pela API e pela tela) ───────── */

/**
 * Divide `desconto` entre os valores, proporcionalmente, sem sobrar nem faltar centavo
 * (maior resto; empate vai para o primeiro). Ex.: 10 em [100, 100, 100] → [4, 3, 3].
 */
export function ratearDesconto(valores: number[], desconto: number): number[] {
  const soma = valores.reduce((a, v) => a + BigInt(v), 0n);
  if (desconto === 0 || soma === 0n) return valores.map(() => 0);
  const d = BigInt(desconto);
  const partes = valores.map((v, i) => {
    const exato = d * BigInt(v);
    return { i, base: exato / soma, resto: exato % soma };
  });
  let faltam = d - partes.reduce((a, p) => a + p.base, 0n);
  const porResto = [...partes].sort((a, b) =>
    a.resto === b.resto ? a.i - b.i : a.resto > b.resto ? -1 : 1,
  );
  for (const p of porResto) {
    if (faltam === 0n) break;
    p.base += 1n;
    faltam -= 1n;
  }
  return partes.map((p) => Number(p.base));
}

export interface ItemParaCalculo {
  quantidade: number;
  precoUnitario: number;
  descontoItem: number;
}

export interface ItemCalculado extends ItemParaCalculo {
  bruto: number;
  descontoRateado: number;
  total: number;
}

export interface CalculoVenda {
  itens: ItemCalculado[];
  /** Soma de quantidade × preço, antes de qualquer desconto. */
  subtotal: number;
  descontoItens: number;
  descontoGeral: number;
  /** Itens + geral. */
  descontoTotal: number;
  total: number;
}

/**
 * Totais da venda (regra V4). O desconto geral é rateado entre os itens pelo valor de cada um
 * já com o desconto do item. Não valida limites: ver `problemasDaVenda`.
 */
export function calcularVenda(itens: ItemParaCalculo[], descontoGeral: number): CalculoVenda {
  const brutos = itens.map((i) => i.quantidade * i.precoUnitario);
  const liquidos = itens.map((i, k) => Math.max(0, brutos[k]! - i.descontoItem));
  const base = liquidos.reduce((a, v) => a + v, 0);
  const geral = Math.min(descontoGeral, base);
  const rateio = ratearDesconto(liquidos, geral);
  const calculados = itens.map((i, k) => ({
    ...i,
    bruto: brutos[k]!,
    descontoRateado: rateio[k]!,
    total: liquidos[k]! - rateio[k]!,
  }));
  const subtotal = brutos.reduce((a, v) => a + v, 0);
  const descontoItens = itens.reduce((a, i) => a + i.descontoItem, 0);
  return {
    itens: calculados,
    subtotal,
    descontoItens,
    descontoGeral,
    descontoTotal: descontoItens + descontoGeral,
    total: base - geral,
  };
}

/** Desconto em % do subtotal (para mostrar), com 2 casas. */
export function percentualDesconto(c: Pick<CalculoVenda, 'subtotal' | 'descontoTotal'>): number {
  return c.subtotal === 0 ? 0 : Math.round((c.descontoTotal * 10_000) / c.subtotal) / 100;
}

/** O desconto passa do limite do vendedor (decisão 10)? Conta exata, sem arredondar. */
export function descontoAcimaDoLimite(
  c: Pick<CalculoVenda, 'subtotal' | 'descontoTotal'>,
  limitePct: number,
): boolean {
  // desconto / subtotal > limite / 100, com o limite em centésimos de ponto (7,5% → 750).
  return (
    BigInt(c.descontoTotal) * 10_000n > BigInt(Math.round(limitePct * 100)) * BigInt(c.subtotal)
  );
}

/** Erros de valor da venda (regra V4): desconto maior que o item ou que o subtotal. */
export function problemasDaVenda(
  itens: ItemParaCalculo[],
  descontoGeral: number,
): { caminho: (string | number)[]; mensagem: string }[] {
  const problemas: { caminho: (string | number)[]; mensagem: string }[] = [];
  let base = 0;
  itens.forEach((i, k) => {
    const bruto = i.quantidade * i.precoUnitario;
    if (bruto > PRECO_MAXIMO) {
      problemas.push({
        caminho: ['itens', k, 'quantidade'],
        mensagem: 'Valor do item alto demais',
      });
    }
    if (i.descontoItem > bruto) {
      problemas.push({
        caminho: ['itens', k, 'descontoItem'],
        mensagem: 'O desconto não pode passar do valor do item',
      });
    }
    base += Math.max(0, bruto - i.descontoItem);
  });
  const subtotal = itens.reduce((a, i) => a + i.quantidade * i.precoUnitario, 0);
  if (subtotal > PRECO_MAXIMO) {
    problemas.push({
      caminho: ['itens'],
      mensagem: 'A venda passa do valor máximo (R$ 999.999,99)',
    });
  }
  if (descontoGeral > base) {
    problemas.push({
      caminho: ['descontoGeral'],
      mensagem: 'O desconto não pode passar do valor da venda',
    });
  }
  return problemas;
}

export interface PagamentoParaConferir {
  tipo: TipoPagamento;
  valor: number;
  parcelas: number;
  /** Só em dinheiro: quanto o cliente entregou (a diferença é o troco). */
  valorRecebido: number | null;
}

/**
 * Regra V5: a soma dos pagamentos é igual ao total; troco só em dinheiro; parcelas só no
 * crédito. Devolve a primeira mensagem de erro, ou `null` se estiver tudo certo.
 */
export function problemaNosPagamentos(
  total: number,
  pagamentos: PagamentoParaConferir[],
): string | null {
  for (const p of pagamentos) {
    const forma = ROTULOS_TIPO_PAGAMENTO[p.tipo];
    if (p.valor <= 0) return `Informe o valor pago em ${forma}.`;
    if (p.tipo !== 'CREDITO' && p.parcelas !== 1) return `Parcelas só no cartão de crédito.`;
    if (p.valorRecebido !== null) {
      if (p.tipo !== 'DINHEIRO') return `Troco só em dinheiro.`;
      if (p.valorRecebido < p.valor) return `O valor recebido em dinheiro é menor que o pago.`;
    }
  }
  const pago = pagamentos.reduce((a, p) => a + p.valor, 0);
  if (pagamentos.length === 0 && total > 0) return 'Informe a forma de pagamento.';
  if (pago < total) return `Faltam ${formatarPreco(total - pago)} para fechar o total.`;
  if (pago > total) {
    return 'Os pagamentos passam do total. Em dinheiro, informe o valor recebido para calcular o troco.';
  }
  return null;
}

/** Troco devolvido (soma do que passou em dinheiro). */
export function trocoDosPagamentos(
  pagamentos: Pick<PagamentoParaConferir, 'valor' | 'valorRecebido'>[],
): number {
  return pagamentos.reduce(
    (a, p) => a + (p.valorRecebido === null ? 0 : p.valorRecebido - p.valor),
    0,
  );
}

/* ── Autorização do gerente ─────────────────────────────────────────────── */

/**
 * O que um gerente pode liberar no caixa de um vendedor, digitando e-mail e senha: desconto
 * acima do limite (decisão 10), saldo negativo (regra E4), cancelamento de venda (V6) e
 * devolução em dinheiro (D4).
 */
export const ACOES_AUTORIZACAO = [
  'DESCONTO',
  'ESTOQUE_NEGATIVO',
  'CANCELAR_VENDA',
  'REEMBOLSO',
] as const;
export type AcaoAutorizacao = (typeof ACOES_AUTORIZACAO)[number];

export const PERMISSAO_DA_ACAO: Record<AcaoAutorizacao, Permissao> = {
  DESCONTO: 'vendas.desconto_sem_limite',
  ESTOQUE_NEGATIVO: 'estoque.autorizar_negativo',
  CANCELAR_VENDA: 'vendas.cancelar',
  REEMBOLSO: 'vendas.reembolsar',
};

export const ROTULOS_ACAO_AUTORIZACAO: Record<AcaoAutorizacao, string> = {
  DESCONTO: 'desconto acima do limite',
  ESTOQUE_NEGATIVO: 'saldo negativo',
  CANCELAR_VENDA: 'cancelamento de venda',
  REEMBOLSO: 'devolução em dinheiro',
};

/** Validade de uma autorização: vale para uma operação, nos próximos minutos. */
export const MINUTOS_AUTORIZACAO = 5;

export const pedirAutorizacaoSchema = z
  .object({
    email: emailSchema,
    senha: z.string().min(1).max(128),
    acoes: z.array(z.enum(ACOES_AUTORIZACAO)).min(1).max(ACOES_AUTORIZACAO.length),
  })
  .strict();
export type PedirAutorizacao = z.infer<typeof pedirAutorizacaoSchema>;

export interface AutorizacaoDto {
  id: string;
  autorizador: UsuarioRefDto;
  acoes: AcaoAutorizacao[];
  expiraEm: string;
}

/* ── Venda ──────────────────────────────────────────────────────────────── */

export const STATUS_VENDA = ['FINALIZADA', 'CANCELADA'] as const;
export type StatusVenda = (typeof STATUS_VENDA)[number];

export const QUANTIDADE_MAXIMA_VENDA = 10_000;

export const itemVendaSchema = z
  .object({
    variacaoId: idSchema,
    quantidade: z.number().int().min(1).max(QUANTIDADE_MAXIMA_VENDA),
    /**
     * Preço que a tela mostrou. Se o cadastro mudou enquanto a venda estava aberta, a API recusa
     * (PRECO_ALTERADO) em vez de cobrar um valor diferente do combinado.
     */
    precoUnitario: precoSchema,
    descontoItem: precoSchema.default(0),
  })
  .strict();

export const pagamentoVendaSchema = z
  .object({
    formaPagamentoId: idSchema,
    valor: precoSchema,
    parcelas: z.number().int().min(1).max(PARCELAS_MAXIMAS).default(1),
    valorRecebido: precoSchema.nullable().default(null),
  })
  .strict();

/** Vale-troca usado como pagamento (regra D5): o vale é a devolução que o gerou. */
export const valeVendaSchema = z
  .object({ devolucaoId: idSchema, valor: precoSchema.refine((v) => v > 0, 'Informe o valor') })
  .strict();

export const criarVendaSchema = z
  .object({
    /**
     * Gerada pela tela quando a venda começa (regra V2). Se o mesmo pedido chegar duas vezes
     * (clique duplo, conexão que caiu), a segunda resposta devolve a venda já gravada.
     */
    chaveIdempotencia: z.uuid(),
    itens: semRepetir(z.array(itemVendaSchema).min(1).max(200)),
    descontoGeral: precoSchema.default(0),
    pagamentos: z.array(pagamentoVendaSchema).max(10).default([]),
    vales: z.array(valeVendaSchema).max(5).default([]),
    observacao: textoOpcional(300).default(null),
    /** Deixa o saldo ficar negativo (gerente, ou vendedor com autorização). */
    autorizarNegativo: z.boolean().default(false),
    /** Autorização do gerente para o que o vendedor não pode fazer sozinho. */
    autorizacaoId: idSchema.nullable().default(null),
  })
  .strict()
  .superRefine((v, ctx) => {
    for (const p of problemasDaVenda(v.itens, v.descontoGeral)) {
      ctx.addIssue({ code: 'custom', path: p.caminho, message: p.mensagem });
    }
    const vales = new Set<string>();
    v.vales.forEach((x, i) => {
      if (vales.has(x.devolucaoId)) {
        ctx.addIssue({ code: 'custom', path: ['vales', i], message: 'Vale repetido' });
      }
      vales.add(x.devolucaoId);
    });
    if (somaVales(v.vales) > calcularVenda(v.itens, v.descontoGeral).total) {
      ctx.addIssue({ code: 'custom', path: ['vales'], message: MENSAGEM_VALE_SEM_TROCO });
    }
  });

export const MENSAGEM_VALE_SEM_TROCO =
  'O vale-troca não dá troco: use no máximo o total da venda (o resto fica no vale).';

export function somaVales(vales: readonly { valor: number }[]): number {
  return vales.reduce((a, v) => a + v.valor, 0);
}
export type CriarVenda = z.infer<typeof criarVendaSchema>;

export const cancelarVendaSchema = z
  .object({
    motivo: z.string().trim().min(3).max(300),
    autorizacaoId: idSchema.nullable().default(null),
  })
  .strict();
export type CancelarVenda = z.infer<typeof cancelarVendaSchema>;

export const filtroVendasSchema = paginacaoSchema.extend({
  status: z.enum(STATUS_VENDA).optional(),
  /** Dias no fuso da empresa (inclusive). */
  de: z.iso.date().optional(),
  ate: z.iso.date().optional(),
  vendedorId: idSchema.optional(),
  formaPagamentoId: idSchema.optional(),
  /** Vendas que contêm este SKU. */
  variacaoId: idSchema.optional(),
  numero: z.coerce.number().int().min(1).optional(),
});
export type FiltroVendas = z.infer<typeof filtroVendasSchema>;

/* ── Respostas ──────────────────────────────────────────────────────────── */

/** O que a tela de venda precisa saber antes de começar. */
export interface ParametrosVendaDto {
  formasPagamento: FormaPagamentoDto[];
  /** Limite de desconto de quem está logado; `null` = sem limite (gerente/admin). */
  descontoMaximoPct: number | null;
  /** A empresa deixa autorizar saldo negativo? */
  permiteAutorizarNegativo: boolean;
}

export interface ItemVendaDto {
  id: string;
  variacao: VariacaoRefDto;
  quantidade: number;
  precoUnitario: number;
  descontoItem: number;
  descontoRateado: number;
  total: number;
  /** Custo médio na hora da venda (só para gerente/admin). */
  custoUnitario: number | null;
  /** Já devolvido pelo cliente (devoluções que valem). */
  quantidadeDevolvida: number;
  valorDevolvido: number;
}

export interface PagamentoVendaDto {
  id: string;
  formaPagamento: { id: string; nome: string; tipo: TipoPagamento };
  valor: number;
  parcelas: number;
  valorRecebido: number | null;
  troco: number;
}

export interface VendaResumoDto {
  id: string;
  numero: number;
  status: StatusVenda;
  vendedor: UsuarioRefDto;
  quantidadeItens: number;
  quantidadeUnidades: number;
  subtotal: number;
  descontoTotal: number;
  total: number;
  /** "Pix + Dinheiro" */
  formasPagamento: string;
  criadoEm: string;
}

export interface VendaDto extends VendaResumoDto {
  descontoItens: number;
  descontoGeral: number;
  troco: number;
  observacao: string | null;
  itens: ItemVendaDto[];
  pagamentos: PagamentoVendaDto[];
  /** Quem liberou desconto acima do limite, se foi preciso. */
  descontoAutorizadoPor: UsuarioRefDto | null;
  /** Quem liberou saldo negativo, se foi preciso. */
  negativoAutorizadoPor: UsuarioRefDto | null;
  /** Custo total e margem (só para gerente/admin). */
  custoTotal: number | null;
  cancelamento: (CancelamentoDto & { autorizadoPor: UsuarioRefDto | null }) | null;
  /** Vales-troca usados para pagar esta venda. */
  vales: { devolucaoId: string; numero: number; valor: number }[];
  /** Devoluções feitas a partir desta venda (inclusive as canceladas). */
  devolucoes: {
    id: string;
    numero: number;
    status: 'CONFIRMADA' | 'CANCELADA';
    valorTotal: number;
    criadoEm: string;
  }[];
}

/** Devoluções registradas no período do fechamento. */
export interface ResumoDevolucoesDto {
  quantidade: number;
  /** Valor devolvido ao cliente (vale + dinheiro). */
  valor: number;
  valorVale: number;
  valorReembolso: number;
  /** Dinheiro devolvido, por forma (sai da gaveta, da conta…). */
  reembolsosPorForma: {
    formaPagamento: { id: string; nome: string; tipo: TipoPagamento };
    total: number;
  }[];
}

/** Totais das vendas finalizadas no filtro (fechamento do dia). */
export interface ResumoVendasDto {
  quantidade: number;
  total: number;
  descontoTotal: number;
  porForma: { formaPagamento: { id: string; nome: string; tipo: TipoPagamento }; total: number }[];
  /** Soma do troco devolvido em dinheiro (para conferir a gaveta). */
  troco: number;
  /** Parte do total paga com vale-troca (não entrou dinheiro). */
  valesUsados: number;
  /** Devoluções do período (sem filtro por número de venda); `null` na busca por número. */
  devolucoes: ResumoDevolucoesDto | null;
}

export interface ListaVendasDto extends Pagina<VendaResumoDto> {
  resumo: ResumoVendasDto;
}
