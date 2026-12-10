import type {
  CategoriaDto,
  ConectorDto,
  CorDto,
  FornecedorDto,
  ItemListaDto,
  MarcaAparelhoDto,
  Pagina,
} from '@loja/shared';
import { useQuery } from '@tanstack/react-query';
import { usePode } from '../sessao/sessao';
import { api } from './cliente';

/*
 * Cadastros usados em filtros e formulários. Ficam em cache por alguns minutos e são
 * invalidados quando a tela de cadastro correspondente grava algo.
 */
const CINCO_MINUTOS = 5 * 60_000;

export function useCategorias() {
  return useQuery({
    queryKey: ['categorias'],
    queryFn: () => api<CategoriaDto[]>('/categorias'),
    staleTime: CINCO_MINUTOS,
  });
}

export type RotaLista = 'marcas' | 'cores' | 'materiais';

export function useLista<T extends ItemListaDto = ItemListaDto>(rota: RotaLista) {
  return useQuery({
    queryKey: [rota],
    queryFn: () => api<T[]>(`/${rota}`),
    staleTime: CINCO_MINUTOS,
  });
}

export const useCores = () => useLista<CorDto>('cores');

export function useConectores() {
  return useQuery({
    queryKey: ['conectores'],
    queryFn: () => api<ConectorDto[]>('/aparelhos/conectores'),
    staleTime: Infinity,
  });
}

export function useMarcasAparelho() {
  return useQuery({
    queryKey: ['marcas-aparelho'],
    queryFn: () => api<MarcaAparelhoDto[]>('/aparelhos/marcas'),
    staleTime: CINCO_MINUTOS,
  });
}

/** Fornecedores ativos para seleção (só para quem gerencia cadastros). */
export function useFornecedoresOpcoes() {
  const pode = usePode('cadastros.gerenciar');
  return useQuery({
    queryKey: ['fornecedores', 'opcoes'],
    queryFn: () =>
      api<Pagina<FornecedorDto>>('/fornecedores', { consulta: { ativo: true, porPagina: 100 } }),
    enabled: pode,
    staleTime: CINCO_MINUTOS,
  });
}

/** Itens ativos (e o selecionado, mesmo inativo) no formato dos Selects do Mantine. */
export function opcoes<T extends { id: string; nome: string; ativo?: boolean }>(
  itens: T[] | undefined,
  manter: (string | null | undefined)[] = [],
) {
  return (itens ?? [])
    .filter((i) => i.ativo !== false || manter.includes(i.id))
    .map((i) => ({ value: i.id, label: i.ativo === false ? `${i.nome} (inativo)` : i.nome }));
}
