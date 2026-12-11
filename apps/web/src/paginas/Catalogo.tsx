import {
  type CompatibilidadeDto,
  type EstoqueResumoDto,
  formatarPreco,
  type ItemCatalogoDto,
  type Pagina,
  situacaoReposicao,
} from '@loja/shared';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Collapse,
  ColorSwatch,
  Group,
  Loader,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core';
import { useDebouncedCallback, useMediaQuery } from '@mantine/hooks';
import { IconAdjustmentsHorizontal, IconSearch } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  opcoes,
  useCategorias,
  useCores,
  useFornecedoresOpcoes,
  useLista,
  useMarcasAparelho,
} from '../api/cadastros';
import { api, mensagemDeErro } from '../api/cliente';
import { Paginacao } from '../componentes/Paginacao';
import { SeletorModelo } from '../componentes/SeletorModelos';
import { usePode, useSessaoAtiva } from '../sessao/sessao';

const POR_PAGINA = 50;
const FILTROS = [
  'busca',
  'estoque',
  'categoriaId',
  'tipoId',
  'marcaAparelhoId',
  'modeloAparelhoId',
  'corId',
  'marcaId',
  'fornecedorId',
] as const;

/** "iPhone 13, iPhone 14" ou "USB-C (conector)". */
export function textoCompatibilidades(lista: CompatibilidadeDto[], maximo = 3): string {
  const nomes = lista.map((c) =>
    c.tipo === 'MODELO' ? c.modelo!.nome : `${c.conector!.nome} (conector)`,
  );
  const extras = nomes.length - maximo;
  return extras > 0 ? `${nomes.slice(0, maximo).join(', ')} +${extras}` : nomes.join(', ');
}

/**
 * Consulta de catálogo: uma linha por SKU. Os filtros ficam na URL, então a consulta pode
 * ser salva nos favoritos ou enviada para outra pessoa.
 */
export function Catalogo() {
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const valor = (k: string) => params.get(k);
  const pagina = Number(valor('pagina') ?? 1);
  const comInativos = valor('inativos') === '1';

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
  const [texto, setTexto] = useState(valor('busca') ?? '');
  const alterarBusca = useDebouncedCallback((busca: string) => alterar({ busca }), 300);
  const limpar = () => {
    alterarBusca.cancel();
    setTexto('');
    setParams({});
  };

  const categorias = useCategorias();
  const cores = useCores();
  const marcas = useLista('marcas');
  const marcasAparelho = useMarcasAparelho();
  const fornecedores = useFornecedoresOpcoes();
  const podeVerFornecedores = usePode('cadastros.gerenciar');
  const sessao = useSessaoAtiva();
  const categoria = categorias.data?.find((c) => c.id === valor('categoriaId'));

  const consulta = useQuery({
    queryKey: ['catalogo', params.toString()],
    queryFn: () =>
      api<Pagina<ItemCatalogoDto>>('/variacoes', {
        consulta: {
          ...Object.fromEntries(FILTROS.map((k) => [k, valor(k)])),
          ativo: comInativos ? undefined : true,
          pagina,
          porPagina: POR_PAGINA,
        },
      }),
    placeholderData: keepPreviousData,
  });
  const temFiltro = FILTROS.some((k) => valor(k)) || comInativos;
  const filtrosAtivos =
    FILTROS.filter((k) => k !== 'busca' && valor(k)).length + (comInativos ? 1 : 0);
  // No celular os filtros ficam recolhidos para a lista aparecer logo abaixo da busca.
  const celular = useMediaQuery('(max-width: 48em)');
  const [verFiltros, setVerFiltros] = useState(false);

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Consulta</Title>
        {consulta.isFetching && <Loader size="sm" />}
      </Group>

      <Paper withBorder p="md">
        <Stack>
          <Group gap="xs" wrap="nowrap">
            <TextInput
              leftSection={<IconSearch size={16} />}
              placeholder={
                celular
                  ? 'Produto, aparelho, cor, SKU…'
                  : 'Busque por produto, aparelho, cor, SKU ou código de barras (ex.: capinha iphone 13)'
              }
              value={texto}
              onChange={(e) => {
                setTexto(e.currentTarget.value);
                alterarBusca(e.currentTarget.value);
              }}
              aria-label="Busca"
              autoFocus
              style={{ flex: 1 }}
            />
            {celular && (
              <Button
                variant={filtrosAtivos ? 'light' : 'default'}
                leftSection={<IconAdjustmentsHorizontal size={16} />}
                onClick={() => setVerFiltros((v) => !v)}
                aria-expanded={verFiltros}
              >
                Filtros{filtrosAtivos ? ` (${filtrosAtivos})` : ''}
              </Button>
            )}
          </Group>
          <Collapse expanded={!celular || verFiltros}>
            <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }}>
              <Select
                label="Categoria"
                placeholder="Todas"
                clearable
                data={opcoes(categorias.data, [valor('categoriaId')])}
                value={valor('categoriaId')}
                onChange={(v) => alterar({ categoriaId: v, tipoId: null })}
              />
              <Select
                label="Tipo"
                placeholder={categoria ? 'Todos' : 'Escolha a categoria'}
                clearable
                disabled={!categoria}
                data={opcoes(categoria?.tipos, [valor('tipoId')])}
                value={valor('tipoId')}
                onChange={(v) => alterar({ tipoId: v })}
              />
              <Select
                label="Marca do aparelho"
                placeholder="Todas"
                clearable
                searchable
                data={opcoes(marcasAparelho.data, [valor('marcaAparelhoId')])}
                value={valor('marcaAparelhoId')}
                onChange={(v) => alterar({ marcaAparelhoId: v })}
              />
              <SeletorModelo
                value={valor('modeloAparelhoId')}
                onChange={(v) => alterar({ modeloAparelhoId: v })}
              />
              <Select
                label="Cor"
                placeholder="Todas"
                clearable
                searchable
                data={opcoes(cores.data, [valor('corId')])}
                value={valor('corId')}
                onChange={(v) => alterar({ corId: v })}
              />
              <Select
                label="Marca do acessório"
                placeholder="Todas"
                clearable
                searchable
                data={opcoes(marcas.data, [valor('marcaId')])}
                value={valor('marcaId')}
                onChange={(v) => alterar({ marcaId: v })}
              />
              {podeVerFornecedores && (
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
              <Select
                label="Estoque na loja"
                placeholder="Todos"
                clearable
                data={[
                  { value: 'COM', label: 'Com estoque' },
                  { value: 'SEM', label: 'Sem estoque' },
                  { value: 'NEGATIVO', label: 'Saldo negativo' },
                  { value: 'BAIXO', label: 'Estoque baixo' },
                  { value: 'SEM_MINIMO', label: 'Sem mínimo definido' },
                ]}
                value={valor('estoque')}
                onChange={(v) => alterar({ estoque: v })}
                disabled={!sessao.lojaAtiva}
              />
              <Stack justify="flex-end" gap={6}>
                <Checkbox
                  label="Incluir inativos"
                  checked={comInativos}
                  onChange={(e) => alterar({ inativos: e.currentTarget.checked ? '1' : null })}
                />
                {temFiltro && (
                  <Button variant="subtle" size="compact-sm" onClick={limpar}>
                    Limpar filtros
                  </Button>
                )}
              </Stack>
            </SimpleGrid>
          </Collapse>
        </Stack>
      </Paper>

      {consulta.isError ? (
        <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>
      ) : celular ? (
        <Stack gap="xs">
          {consulta.data?.itens.map((item) => (
            <Paper
              key={item.id}
              withBorder
              p="sm"
              style={{ cursor: 'pointer' }}
              onClick={() => navegar(`/produtos/${item.produto.id}`)}
            >
              <Group justify="space-between" align="flex-start" wrap="nowrap">
                <div>
                  <Text size="sm" fw={500}>
                    {item.produto.nome}
                    {item.complemento ? ` · ${item.complemento}` : ''}
                  </Text>
                  <Text size="sm">{textoCompatibilidades(item.compatibilidades)}</Text>
                  {item.cor && <AmostraCor cor={item.cor} />}
                  <Text size="xs" c="dimmed" ff="monospace">
                    {item.sku}
                    {(!item.ativo || !item.produto.ativo) && ' · inativo'}
                  </Text>
                </div>
                <Stack gap={0} align="flex-end">
                  <Text fw={600} style={{ whiteSpace: 'nowrap' }}>
                    {formatarPreco(item.precoVenda)}
                  </Text>
                  {item.estoque && <Saldo estoque={item.estoque} sufixo />}
                </Stack>
              </Group>
            </Paper>
          ))}
          {consulta.data?.total === 0 && (
            <Text c="dimmed" ta="center" py="xl">
              Nenhum produto encontrado.
            </Text>
          )}
        </Stack>
      ) : (
        <Paper withBorder>
          <Table.ScrollContainer minWidth={840}>
            <Table highlightOnHover verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>SKU</Table.Th>
                  <Table.Th>Produto</Table.Th>
                  <Table.Th>Cor</Table.Th>
                  <Table.Th>Compatível com</Table.Th>
                  <Table.Th ta="right">Preço</Table.Th>
                  {sessao.lojaAtiva && <Table.Th ta="right">Estoque</Table.Th>}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {consulta.data?.itens.map((item) => (
                  <Table.Tr
                    key={item.id}
                    style={{ cursor: 'pointer' }}
                    onClick={() => navegar(`/produtos/${item.produto.id}`)}
                  >
                    <Table.Td>
                      <Text ff="monospace" size="sm">
                        {item.sku}
                      </Text>
                      {(!item.ativo || !item.produto.ativo) && (
                        <Badge color="gray" size="xs">
                          inativo
                        </Badge>
                      )}
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">
                        {item.produto.nome}
                        {item.complemento ? ` · ${item.complemento}` : ''}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {[
                          item.produto.categoria.nome,
                          item.produto.tipo?.nome,
                          item.produto.marca?.nome,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    </Table.Td>
                    <Table.Td>{item.cor && <AmostraCor cor={item.cor} />}</Table.Td>
                    <Table.Td>
                      <Tooltip
                        label={textoCompatibilidades(item.compatibilidades, 100)}
                        disabled={item.compatibilidades.length <= 3}
                        multiline
                        maw={400}
                      >
                        <Text size="sm">{textoCompatibilidades(item.compatibilidades)}</Text>
                      </Tooltip>
                    </Table.Td>
                    <Table.Td ta="right">
                      <Text size="sm" fw={500}>
                        {formatarPreco(item.precoVenda)}
                      </Text>
                    </Table.Td>
                    {item.estoque && (
                      <Table.Td ta="right">
                        <Saldo estoque={item.estoque} />
                        {item.estoque.localizacao && (
                          <Text size="xs" c="dimmed">
                            {item.estoque.localizacao}
                          </Text>
                        )}
                      </Table.Td>
                    )}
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
          aoMudar={(p) => alterar({ pagina: String(p) })}
        />
      )}
    </Stack>
  );
}

function AmostraCor({ cor }: { cor: NonNullable<ItemCatalogoDto['cor']> }) {
  return (
    <Group gap={6} wrap="nowrap">
      <ColorSwatch
        size={14}
        color={cor.hex ?? 'transparent'}
        withShadow={false}
        style={{ border: '1px solid var(--mantine-color-gray-4)' }}
      />
      <Text size="sm">{cor.nome}</Text>
    </Group>
  );
}

/** Saldo na loja: vermelho quando acabou (ou está negativo); laranja quando chegou ao mínimo. */
function Saldo({ estoque, sufixo = false }: { estoque: EstoqueResumoDto; sufixo?: boolean }) {
  const baixo = situacaoReposicao(estoque.quantidade, estoque.minimo) === 'BAIXO';
  const cor = estoque.quantidade <= 0 ? 'red' : baixo ? 'orange.8' : undefined;
  return (
    <Text
      size="sm"
      c={cor}
      fw={cor ? 600 : undefined}
      title={baixo ? `Estoque baixo (mínimo ${estoque.minimo})` : undefined}
      style={{ whiteSpace: 'nowrap' }}
    >
      {estoque.quantidade}
      {sufixo ? ' em estoque' : ''}
      {baixo ? ' · baixo' : ''}
    </Text>
  );
}
