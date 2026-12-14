import { lerPreco, type ParametrosVendaDto } from '@loja/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from './cliente';
import type { ItemEscolhido } from './estoque';

export function useParametrosVenda() {
  return useQuery({
    queryKey: ['vendas', 'parametros'],
    queryFn: () => api<ParametrosVendaDto>('/vendas/parametros'),
    staleTime: 60_000,
  });
}

/**
 * Desconto digitado: "10%" (sobre a base) ou valor ("5,00"). Vazio = 0; inválido = `null`.
 */
export function lerDesconto(texto: string, base: number): number | null {
  const t = texto.trim();
  if (t === '') return 0;
  if (t.endsWith('%')) {
    const n = Number(t.slice(0, -1).trim().replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 100) return null;
    return Math.round((base * n) / 100);
  }
  return lerPreco(t);
}

export interface LinhaVenda {
  item: ItemEscolhido;
  quantidade: number | string;
  /** Texto do desconto do item ("10%" ou "5,00"). */
  desconto: string;
}

export interface LinhaPagamento {
  id: string;
  formaPagamentoId: string;
  valor: number;
  parcelas: number;
  valorRecebido: number | null;
}

/** Vale-troca lançado no caixa (o número é o da devolução), com o saldo que tinha ao ler. */
export interface LinhaVale {
  devolucaoId: string;
  numero: number;
  saldo: number;
}

/**
 * Quanto de cada vale entra na venda: na ordem em que foram lidos, até o total (o vale não dá
 * troco, o resto fica nele). Recalculado a cada mudança do carrinho.
 */
export function valesAplicados(
  vales: LinhaVale[],
  total: number,
): (LinhaVale & { valor: number })[] {
  let resta = total;
  return vales.map((v) => {
    const valor = Math.max(0, Math.min(v.saldo, resta));
    resta -= valor;
    return { ...v, valor };
  });
}

export interface Carrinho {
  /** Chave de idempotência (regra V2): a mesma enquanto a venda não for gravada. */
  chave: string;
  itens: LinhaVenda[];
  descontoGeral: string;
  pagamentos: LinhaPagamento[];
  /** Ausente em carrinhos guardados antes da Fase 7. */
  vales?: LinhaVale[];
  observacao: string;
}

export const carrinhoVazio = (): Carrinho => ({
  chave: crypto.randomUUID(),
  itens: [],
  descontoGeral: '',
  pagamentos: [],
  vales: [],
  observacao: '',
});

/**
 * Carrinho guardado no navegador, por usuário e loja: recarregar a página ou cair a internet
 * não perde a venda em andamento.
 */
export function useCarrinho(usuarioId: string, lojaId: string) {
  const chave = `loja:venda:${usuarioId}:${lojaId}`;
  const [carrinho, setCarrinho] = useState<Carrinho>(() => {
    try {
      const salvo = localStorage.getItem(chave);
      if (salvo) return JSON.parse(salvo) as Carrinho;
    } catch {
      // Conteúdo inválido: começa vazio.
    }
    return carrinhoVazio();
  });
  useEffect(() => {
    localStorage.setItem(chave, JSON.stringify(carrinho));
  }, [chave, carrinho]);
  return [carrinho, setCarrinho] as const;
}
