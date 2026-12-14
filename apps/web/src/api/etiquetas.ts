import {
  type DadosEtiquetaDto,
  type ModeloEtiquetaDto,
  QUANTIDADE_MAXIMA_POR_ITEM,
} from '@loja/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useSessaoAtiva } from '../sessao/sessao';
import { api } from './cliente';

/** Uma linha da fila de impressão: o item e quantas etiquetas. */
export interface LinhaFila {
  variacaoId: string;
  quantidade: number;
}

/** A fila fica no navegador, por usuário e loja (como o carrinho do caixa). */
const chaveFila = (usuarioId: string, lojaId: string) => `loja:etiquetas:${usuarioId}:${lojaId}`;

export function lerFila(usuarioId: string, lojaId: string): LinhaFila[] {
  try {
    const salvo = localStorage.getItem(chaveFila(usuarioId, lojaId));
    if (salvo) return JSON.parse(salvo) as LinhaFila[];
  } catch {
    // Conteúdo inválido: começa vazia.
  }
  return [];
}

function gravarFila(usuarioId: string, lojaId: string, fila: LinhaFila[]) {
  localStorage.setItem(chaveFila(usuarioId, lojaId), JSON.stringify(fila));
}

/** Soma `novos` à fila: item que já está nela ganha mais etiquetas (até o limite por item). */
export function somarNaFila(fila: LinhaFila[], novos: LinhaFila[]): LinhaFila[] {
  const resultado = fila.map((l) => ({ ...l }));
  for (const n of novos) {
    const existente = resultado.find((l) => l.variacaoId === n.variacaoId);
    if (existente) {
      existente.quantidade = Math.min(
        QUANTIDADE_MAXIMA_POR_ITEM,
        existente.quantidade + n.quantidade,
      );
    } else {
      resultado.push({ ...n, quantidade: Math.min(QUANTIDADE_MAXIMA_POR_ITEM, n.quantidade) });
    }
  }
  return resultado;
}

export function useFila(usuarioId: string, lojaId: string) {
  const [fila, setFila] = useState<LinhaFila[]>(() => lerFila(usuarioId, lojaId));
  useEffect(() => gravarFila(usuarioId, lojaId, fila), [usuarioId, lojaId, fila]);
  return [fila, setFila] as const;
}

/**
 * Atalho das outras telas (entrada, produto, pendentes): põe os itens na fila da loja ativa e
 * abre a tela de etiquetas.
 */
export function useMandarParaEtiquetas() {
  const sessao = useSessaoAtiva();
  const navegar = useNavigate();
  return useCallback(
    (itens: LinhaFila[]) => {
      const lojaId = sessao.lojaAtiva?.id;
      if (!lojaId) return;
      const usuarioId = sessao.usuario.id;
      gravarFila(usuarioId, lojaId, somarNaFila(lerFila(usuarioId, lojaId), itens));
      navegar('/etiquetas');
    },
    [sessao, navegar],
  );
}

export function useModelosEtiqueta() {
  return useQuery({
    queryKey: ['etiquetas', 'modelos'],
    queryFn: () => api<ModeloEtiquetaDto[]>('/etiquetas/modelos'),
  });
}

/** Etiqueta de exemplo, para ver o modelo antes de imprimir. */
export const ETIQUETA_EXEMPLO: DadosEtiquetaDto = {
  variacaoId: 'exemplo',
  produtoId: 'exemplo',
  sku: 'CAI-IP15PM-PRT',
  nome: 'Capinha Anti Impacto',
  detalhe: 'Preto · iPhone 15 Pro Max',
  preco: 4990,
  codigoBarras: '2000000000015',
  ativo: true,
};
