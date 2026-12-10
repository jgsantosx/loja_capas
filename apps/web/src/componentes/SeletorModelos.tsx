import type { ModeloAparelhoDto, Pagina } from '@loja/shared';
import { MultiSelect, type MultiSelectProps, Select, type SelectProps } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/cliente';

export interface ModeloEscolhido {
  id: string;
  nome: string;
  marca: string;
}

const rotulo = (m: ModeloEscolhido) => `${m.marca} ${m.nome}`;

/** Busca de modelos no servidor (aceita "iphone15promax", "s24u"…). */
function useBuscaModelos(busca: string) {
  const [termo] = useDebouncedValue(busca, 250);
  return useQuery({
    queryKey: ['modelos-opcoes', termo],
    queryFn: () =>
      api<Pagina<ModeloAparelhoDto>>('/aparelhos/modelos', {
        consulta: { busca: termo, ativo: true, porPagina: 30 },
      }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
}

const paraEscolhido = (m: ModeloAparelhoDto): ModeloEscolhido => ({
  id: m.id,
  nome: m.nome,
  marca: m.marca.nome,
});

type PropsMultiplo = Omit<MultiSelectProps, 'data' | 'value' | 'onChange'> & {
  value: ModeloEscolhido[];
  onChange: (modelos: ModeloEscolhido[]) => void;
};

/** Vários modelos (grade, compatibilidade de um SKU). */
export function SeletorModelos({ value, onChange, ...props }: PropsMultiplo) {
  const [busca, setBusca] = useState('');
  const { data } = useBuscaModelos(busca);
  const conhecidos = new Map(value.map((m) => [m.id, m]));
  for (const m of data?.itens ?? []) conhecidos.set(m.id, paraEscolhido(m));
  return (
    <MultiSelect
      label="Modelos de aparelho"
      placeholder="Digite para buscar (ex.: iphone 15, s24u)"
      searchable
      hidePickedOptions
      clearable
      searchValue={busca}
      onSearchChange={setBusca}
      filter={({ options }) => options}
      nothingFoundMessage="Nenhum modelo encontrado"
      data={[...conhecidos.values()].map((m) => ({ value: m.id, label: rotulo(m) }))}
      value={value.map((m) => m.id)}
      onChange={(ids) => onChange(ids.map((id) => conhecidos.get(id)!))}
      {...props}
    />
  );
}

type PropsUnico = Omit<SelectProps, 'data' | 'value' | 'onChange'> & {
  value: string | null;
  onChange: (id: string | null) => void;
};

/** Um modelo (filtro da consulta). Busca o nome sozinho se vier só o id (ex.: da URL). */
export function SeletorModelo({ value, onChange, ...props }: PropsUnico) {
  const [busca, setBusca] = useState('');
  const { data } = useBuscaModelos(busca);
  const doValor = useQuery({
    queryKey: ['modelo', value],
    queryFn: () => api<ModeloAparelhoDto>(`/aparelhos/modelos/${value}`),
    enabled: !!value,
    staleTime: Infinity,
  });
  const conhecidos = new Map<string, ModeloEscolhido>();
  if (doValor.data) conhecidos.set(doValor.data.id, paraEscolhido(doValor.data));
  for (const m of data?.itens ?? []) conhecidos.set(m.id, paraEscolhido(m));
  return (
    <Select
      label="Modelo do aparelho"
      placeholder="Digite para buscar"
      searchable
      clearable
      searchValue={busca}
      onSearchChange={setBusca}
      filter={({ options }) => options}
      nothingFoundMessage="Nenhum modelo encontrado"
      data={[...conhecidos.values()].map((m) => ({ value: m.id, label: rotulo(m) }))}
      value={value}
      onChange={onChange}
      {...props}
    />
  );
}
