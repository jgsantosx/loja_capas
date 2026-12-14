import type { ItemCatalogoDto, Pagina, SaldoLojaDto, VariacaoRefDto } from '@loja/shared';
import { api } from './cliente';

/** Consultas que mudam quando o estoque é movimentado (para recarregar depois de gravar). */
export const CONSULTAS_ESTOQUE = [
  ['catalogo'],
  ['produto'],
  ['estoque'],
  ['entradas'],
  ['saidas'],
  ['inventarios'],
  ['vendas'],
  ['devolucoes'],
  ['reposicao'],
  ['relatorios'],
];

export interface SaldosDto {
  variacao: VariacaoRefDto;
  lojas: SaldoLojaDto[];
}

/** Item escolhido para um documento (entrada, saída, contagem). */
export interface ItemEscolhido {
  id: string;
  sku: string;
  descricao: string;
  /** Saldo na loja ativa quando o item foi escolhido. */
  saldo: number;
  custoMedio: number | null;
  /** Preço de venda efetivo, em centavos. */
  precoVenda: number;
}

/** "Capinha Anti Impacto · Preto · iPhone 13, iPhone 14" a partir do item do catálogo. */
export function descricaoItem(item: ItemCatalogoDto): string {
  const aparelhos = item.compatibilidades.map((c) =>
    c.tipo === 'MODELO' ? c.modelo!.nome : c.conector!.nome,
  );
  const extras = aparelhos.length - 3;
  return [
    item.produto.nome,
    item.cor?.nome,
    item.complemento,
    extras > 0 ? `${aparelhos.slice(0, 3).join(', ')} +${extras}` : aparelhos.join(', '),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function paraItemEscolhido(item: ItemCatalogoDto): ItemEscolhido {
  return {
    id: item.id,
    sku: item.sku,
    descricao: descricaoItem(item),
    saldo: item.estoque?.quantidade ?? 0,
    custoMedio: item.estoque?.custoMedio ?? null,
    precoVenda: item.precoVenda,
  };
}

/** Busca no catálogo (mesma busca da Consulta: texto, SKU ou código de barras). */
export function buscarItens(busca: string, porPagina = 15) {
  return api<Pagina<ItemCatalogoDto>>('/variacoes', {
    consulta: { busca, porPagina, ativo: true },
  });
}

/** "12/12/2026 14:30". */
export function dataHora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

/** "2026-12-01" → "01/12/2026" (sem fuso: é uma data de documento). */
export function dataSimples(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

/** +5 / −3 com sinal sempre visível. */
export function comSinal(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0';
}
