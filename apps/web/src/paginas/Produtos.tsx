import { formatarPreco, type Pagina, type ProdutoResumoDto } from '@loja/shared';
import {
  Alert,
  Badge,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useDebouncedCallback } from '@mantine/hooks';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { opcoes, useCategorias, useFornecedoresOpcoes } from '../api/cadastros';
import { api, mensagemDeErro } from '../api/cliente';
import { Paginacao } from '../componentes/Paginacao';
import { usePode } from '../sessao/sessao';

const POR_PAGINA = 50;

function faixa(p: ProdutoResumoDto): string {
  if (p.precoMinimo === null || p.precoMaximo === null) return formatarPreco(p.precoVenda);
  return p.precoMinimo === p.precoMaximo
    ? formatarPreco(p.precoMinimo)
    : `${formatarPreco(p.precoMinimo)} – ${formatarPreco(p.precoMaximo)}`;
}

export function Produtos() {
  const navegar = useNavigate();
  const pode = usePode('cadastros.gerenciar');
  const [params, setParams] = useSearchParams();
  const valor = (k: string) => params.get(k);
  const pagina = Number(valor('pagina') ?? 1);
  const situacao = valor('situacao') ?? 'ativos';
  const [texto, setTexto] = useState(valor('busca') ?? '');
  const alterar = (mudancas: Record<string, string | null>) =>
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual);
        for (const [k, v] of Object.entries(mudancas)) {
          if (v) novo.set(k, v);
          else novo.delete(k);
        }
        if (!('pagina' in mudancas)) novo.delete('pagina');
        return novo;
      },
      { replace: true },
    );
  const alterarBusca = useDebouncedCallback((busca: string) => alterar({ busca }), 300);
  const categorias = useCategorias();
  const fornecedores = useFornecedoresOpcoes();

  const consulta = useQuery({
    queryKey: ['produtos', params.toString()],
    queryFn: () =>
      api<Pagina<ProdutoResumoDto>>('/produtos', {
        consulta: {
          busca: valor('busca'),
          categoriaId: valor('categoriaId'),
          fornecedorId: valor('fornecedorId'),
          ativo: situacao === 'todos' ? undefined : situacao === 'ativos',
          pagina,
          porPagina: POR_PAGINA,
        },
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Produtos</Title>
        {pode && (
          <Button component={Link} to="/produtos/novo" leftSection={<IconPlus size={16} />}>
            Novo produto
          </Button>
        )}
      </Group>
      <Paper withBorder p="md">
        <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }}>
          <TextInput
            label="Busca"
            leftSection={<IconSearch size={16} />}
            placeholder="Nome, SKU ou código de barras"
            value={texto}
            onChange={(e) => {
              setTexto(e.currentTarget.value);
              alterarBusca(e.currentTarget.value);
            }}
          />
          <Select
            label="Categoria"
            placeholder="Todas"
            clearable
            data={opcoes(categorias.data, [valor('categoriaId')])}
            value={valor('categoriaId')}
            onChange={(v) => alterar({ categoriaId: v })}
          />
          {pode && (
            <Select
              label="Fornecedor"
              placeholder="Todos"
              clearable
              searchable
              data={(fornecedores.data?.itens ?? []).map((f) => ({
                value: f.id,
                label: f.nomeFantasia ?? f.razaoSocial,
              }))}
              value={valor('fornecedorId')}
              onChange={(v) => alterar({ fornecedorId: v })}
            />
          )}
          <Stack gap={4} justify="flex-end">
            <SegmentedControl
              value={situacao}
              onChange={(v) => alterar({ situacao: v === 'ativos' ? null : v })}
              data={[
                { value: 'ativos', label: 'Ativos' },
                { value: 'inativos', label: 'Inativos' },
                { value: 'todos', label: 'Todos' },
              ]}
            />
          </Stack>
        </SimpleGrid>
      </Paper>

      {consulta.isError ? (
        <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>
      ) : (
        <Paper withBorder>
          <Table.ScrollContainer minWidth={760}>
            <Table highlightOnHover verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Produto</Table.Th>
                  <Table.Th>Marca</Table.Th>
                  <Table.Th>Variações</Table.Th>
                  <Table.Th>Fornecedor</Table.Th>
                  <Table.Th ta="right">Preço</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {consulta.data?.itens.map((p) => (
                  <Table.Tr
                    key={p.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => navegar(`/produtos/${p.id}`)}
                  >
                    <Table.Td>
                      <Group gap="xs">
                        <Text size="sm" fw={500}>
                          {p.nome}
                        </Text>
                        {!p.ativo && (
                          <Badge color="gray" size="xs">
                            inativo
                          </Badge>
                        )}
                      </Group>
                      <Text size="xs" c="dimmed">
                        {[p.categoria.nome, p.tipo?.nome].filter(Boolean).join(' · ')}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{p.marca?.nome ?? '—'}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">
                        {p.variacoes.ativas}
                        {p.variacoes.total !== p.variacoes.ativas &&
                          ` (+${p.variacoes.total - p.variacoes.ativas} inativas)`}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{p.fornecedorPrincipal?.nome ?? '—'}</Text>
                    </Table.Td>
                    <Table.Td ta="right">
                      <Text size="sm">{faixa(p)}</Text>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          {consulta.data?.total === 0 && (
            <Text c="dimmed" ta="center" py="xl">
              Nenhum produto encontrado.
            </Text>
          )}
        </Paper>
      )}
      {consulta.data && (
        <Paginacao
          total={consulta.data.total}
          pagina={pagina}
          porPagina={POR_PAGINA}
          aoMudar={(n) => alterar({ pagina: String(n) })}
        />
      )}
    </Stack>
  );
}
