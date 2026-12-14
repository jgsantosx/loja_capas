import { z } from 'zod';
import { booleanoConsultaSchema, idSchema, type Pagina, paginacaoSchema } from './comum.js';
import {
  type CancelamentoDto,
  STATUS_DOCUMENTO,
  type StatusDocumento,
  type UsuarioRefDto,
  type VariacaoRefDto,
} from './estoque.js';
import { QUANTIDADE_MAXIMA_VENDA, type StatusVenda, type TipoPagamento } from './vendas.js';

/*
 * Trocas e devoluções (Fase 7). Regras D1–D8 de docs/arquitetura.md. Valores em centavos.
 *
 * Uma devolução desfaz parte (ou tudo) de uma venda: os itens voltam ao estoque ou ficam como
 * perda (defeito), e o valor pago volta ao cliente em vale-troca ou em dinheiro. A troca é uma
 * devolução em vale seguida de uma venda nova paga com o vale.
 */

/** O que acontece com o item devolvido. */
export const DESTINOS_DEVOLUCAO = ['ESTOQUE', 'DEFEITO'] as const;
export type DestinoDevolucao = (typeof DESTINOS_DEVOLUCAO)[number];

export const ROTULOS_DESTINO_DEVOLUCAO: Record<DestinoDevolucao, string> = {
  ESTOQUE: 'Volta para o estoque',
  DEFEITO: 'Com defeito (perda)',
};

/** Como o valor volta ao cliente. */
export const RESTITUICOES = ['VALE', 'REEMBOLSO'] as const;
export type Restituicao = (typeof RESTITUICOES)[number];

export const ROTULOS_RESTITUICAO: Record<Restituicao, string> = {
  VALE: 'Vale-troca',
  REEMBOLSO: 'Devolver o dinheiro',
};

/**
 * Valor a devolver por `quantidade` unidades de um item da venda (regra D2): o que o cliente
 * pagou pelo item (já com os descontos), proporcional às unidades. O arredondamento é feito
 * sobre o acumulado, então devolver tudo — de uma vez ou aos poucos — dá exatamente o total do
 * item, nunca mais.
 */
export function valorDaDevolucao(
  item: { quantidade: number; total: number },
  devolvido: { quantidade: number; valor: number },
  quantidade: number,
): number {
  const restante = item.total - devolvido.valor;
  const ate = devolvido.quantidade + quantidade;
  if (ate >= item.quantidade) return Math.max(0, restante);
  const acumulado = Math.round((item.total * ate) / item.quantidade);
  return Math.max(0, Math.min(acumulado - devolvido.valor, restante));
}

export const itemDevolucaoSchema = z
  .object({
    vendaItemId: idSchema,
    quantidade: z.number().int().min(1).max(QUANTIDADE_MAXIMA_VENDA),
    destino: z.enum(DESTINOS_DEVOLUCAO),
  })
  .strict();

export const criarDevolucaoSchema = z
  .object({
    /** Gerada pela tela: o mesmo pedido duas vezes devolve a devolução já gravada. */
    chaveIdempotencia: z.uuid(),
    vendaId: idSchema,
    itens: z.array(itemDevolucaoSchema).min(1).max(200),
    motivo: z.string().trim().min(3).max(300),
    restituicao: z.enum(RESTITUICOES),
    /** Só no reembolso: por onde o dinheiro volta (dinheiro, Pix, estorno no cartão…). */
    formaReembolsoId: idSchema.nullable().default(null),
    /** Autorização do gerente para o vendedor devolver dinheiro. */
    autorizacaoId: idSchema.nullable().default(null),
  })
  .strict()
  .superRefine((d, ctx) => {
    const vistos = new Set<string>();
    d.itens.forEach((i, k) => {
      if (vistos.has(i.vendaItemId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['itens', k, 'vendaItemId'],
          message: 'Item repetido: junte as quantidades numa linha só',
        });
      }
      vistos.add(i.vendaItemId);
    });
    if (d.restituicao === 'REEMBOLSO' && !d.formaReembolsoId) {
      ctx.addIssue({
        code: 'custom',
        path: ['formaReembolsoId'],
        message: 'Escolha como o dinheiro volta ao cliente',
      });
    }
    if (d.restituicao === 'VALE' && d.formaReembolsoId) {
      ctx.addIssue({
        code: 'custom',
        path: ['formaReembolsoId'],
        message: 'No vale-troca não há forma de reembolso',
      });
    }
  });
export type CriarDevolucao = z.infer<typeof criarDevolucaoSchema>;

export const filtroDevolucoesSchema = paginacaoSchema.extend({
  status: z.enum(STATUS_DOCUMENTO).optional(),
  /** Dias no fuso da empresa (inclusive). */
  de: z.iso.date().optional(),
  ate: z.iso.date().optional(),
  numero: z.coerce.number().int().min(1).optional(),
  /** Só vales com saldo para usar. */
  comSaldo: booleanoConsultaSchema.optional(),
});
export type FiltroDevolucoes = z.infer<typeof filtroDevolucoesSchema>;

/** Vale-troca procurado no caixa: o número é o da devolução. */
export const consultaValeSchema = z.object({ numero: z.coerce.number().int().min(1) });
export type ConsultaVale = z.infer<typeof consultaValeSchema>;

/* ── Respostas ──────────────────────────────────────────────────────────── */

export interface ItemDevolucaoDto {
  id: string;
  vendaItemId: string;
  variacao: VariacaoRefDto;
  quantidade: number;
  valor: number;
  destino: DestinoDevolucao;
  /** Custo com que o item tinha saído na venda (só para gerente/admin). */
  custoUnitario: number | null;
}

/** Venda paga (em parte) com o vale. */
export interface UsoValeDto {
  venda: { id: string; numero: number; status: StatusVenda };
  valor: number;
  criadoEm: string;
}

export interface DevolucaoResumoDto {
  id: string;
  numero: number;
  status: StatusDocumento;
  venda: { id: string; numero: number };
  quantidadeUnidades: number;
  valorTotal: number;
  valorVale: number;
  /** Quanto do vale ainda pode ser usado (0 se a devolução foi cancelada). */
  saldoVale: number;
  valorReembolso: number;
  formaReembolso: { id: string; nome: string; tipo: TipoPagamento } | null;
  criadoPor: UsuarioRefDto;
  criadoEm: string;
}

export interface DevolucaoDto extends DevolucaoResumoDto {
  motivo: string;
  itens: ItemDevolucaoDto[];
  usosVale: UsoValeDto[];
  reembolsoAutorizadoPor: UsuarioRefDto | null;
  /** Custo dos itens devolvidos (só para gerente/admin). */
  custoTotal: number | null;
  cancelamento: CancelamentoDto | null;
}

/** Vale-troca procurado no caixa pelo número. */
export interface ValeTrocaDto {
  devolucaoId: string;
  numero: number;
  valor: number;
  saldo: number;
  criadoEm: string;
}

export type ListaDevolucoesDto = Pagina<DevolucaoResumoDto>;
