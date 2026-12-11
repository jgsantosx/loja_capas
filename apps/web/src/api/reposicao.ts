import type {
  AtualizarMinimoMaximo,
  GrupoFornecedorReposicaoDto,
  ListaCompraDto,
  ListaReposicaoDto,
  ResumoReposicaoDto,
} from '@loja/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { usePode, useSessaoAtiva } from '../sessao/sessao';
import { api, type Consulta } from './cliente';

const UM_MINUTO = 60_000;

/**
 * Quantos itens estão sem estoque ou baixos na loja ativa (para o menu). Recarrega depois de
 * qualquer movimentação feita aqui (CONSULTAS_ESTOQUE) e, a cada minuto, para pegar as vendas
 * dos outros caixas.
 */
export function useResumoReposicao() {
  const sessao = useSessaoAtiva();
  const pode = usePode('estoque.consultar');
  return useQuery({
    queryKey: ['reposicao', 'resumo', sessao.lojaAtiva?.id],
    queryFn: () => api<ResumoReposicaoDto>('/reposicao/resumo'),
    enabled: pode && Boolean(sessao.lojaAtiva),
    refetchInterval: UM_MINUTO,
  });
}

export function useReposicao(filtro: Consulta) {
  const sessao = useSessaoAtiva();
  return useQuery({
    queryKey: ['reposicao', 'lista', sessao.lojaAtiva?.id, filtro],
    queryFn: () => api<ListaReposicaoDto>('/reposicao', { consulta: filtro }),
    placeholderData: keepPreviousData,
    refetchInterval: UM_MINUTO,
  });
}

export function useFornecedoresReposicao() {
  const sessao = useSessaoAtiva();
  return useQuery({
    queryKey: ['reposicao', 'fornecedores', sessao.lojaAtiva?.id],
    queryFn: () => api<GrupoFornecedorReposicaoDto[]>('/reposicao/fornecedores'),
  });
}

export function useListaCompra(fornecedorId: string | null) {
  const sessao = useSessaoAtiva();
  return useQuery({
    queryKey: ['reposicao', 'compra', sessao.lojaAtiva?.id, fornecedorId],
    queryFn: () =>
      api<ListaCompraDto>('/reposicao/compra', { consulta: { fornecedorId: fornecedorId! } }),
    enabled: fornecedorId !== null,
  });
}

export function salvarMinimoMaximo(dados: AtualizarMinimoMaximo) {
  return api<{ alterados: number }>('/reposicao/minimo-maximo', { metodo: 'PUT', corpo: dados });
}

/** Valor do campo de quantidade para a API: vazio = não definido. */
export function limiteDoCampo(valor: number | string): number | null {
  return valor === '' || valor === null ? null : Number(valor);
}
