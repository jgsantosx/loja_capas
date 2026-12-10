import type { Login, Permissao, SessaoDto } from '@loja/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ErroApi } from '../api/cliente';

export const CHAVE_SESSAO = ['sessao'] as const;

/** Sessão atual; `null` quando não há login (a tela de login é mostrada). */
export function useSessao() {
  return useQuery({
    queryKey: CHAVE_SESSAO,
    queryFn: async (): Promise<SessaoDto | null> => {
      try {
        return await api<SessaoDto>('/auth/sessao');
      } catch (e) {
        if (e instanceof ErroApi && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
  });
}

/** Sessão garantida (usar só dentro da área logada). */
export function useSessaoAtiva(): SessaoDto {
  const { data } = useSessao();
  if (!data) throw new Error('useSessaoAtiva fora da área logada');
  return data;
}

export function usePode(permissao: Permissao): boolean {
  const { data } = useSessao();
  return data?.permissoes.includes(permissao) ?? false;
}

export function useLogin() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: (dados: Login) => api<SessaoDto>('/auth/login', { metodo: 'POST', corpo: dados }),
    onSuccess: (sessao) => cliente.setQueryData(CHAVE_SESSAO, sessao),
  });
}

export function useLogout() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { metodo: 'POST' }),
    onSettled: () => {
      cliente.clear();
      cliente.setQueryData(CHAVE_SESSAO, null);
    },
  });
}

export function useTrocarLoja() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: (lojaId: string) =>
      api<SessaoDto>('/auth/sessao/loja', { metodo: 'PUT', corpo: { lojaId } }),
    onSuccess: (sessao) => {
      // Dados por loja (estoque, vendas) precisam ser recarregados.
      cliente.clear();
      cliente.setQueryData(CHAVE_SESSAO, sessao);
    },
  });
}
