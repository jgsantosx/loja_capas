import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSessaoAtiva } from '../sessao/sessao';
import { api, type Consulta } from './cliente';

/** Rotas de `/relatorios`. */
export type RotaRelatorio = 'resumo' | 'vendas' | 'produtos' | 'estoque-parado' | 'movimento';

/**
 * Um relatório da loja ativa. Mantém o resultado anterior na tela enquanto o novo filtro
 * carrega, para a tabela não piscar.
 */
export function useRelatorio<T>(rota: RotaRelatorio, consulta: Consulta, ativo = true) {
  const sessao = useSessaoAtiva();
  return useQuery({
    queryKey: ['relatorios', rota, sessao.lojaAtiva?.id, consulta],
    queryFn: () => api<T>(`/relatorios/${rota}`, { consulta }),
    enabled: ativo && Boolean(sessao.lojaAtiva),
    placeholderData: keepPreviousData,
  });
}
