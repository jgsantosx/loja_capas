import {
  type CriterioSugestao,
  formatarPreco,
  type GrupoFornecedorReposicaoDto,
  type ItemReposicaoDto,
  type ParametrosReposicaoDto,
  ROTULOS_SITUACAO_REPOSICAO,
  type SituacaoReposicao,
  textoPedido,
} from '@loja/shared';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { useDebouncedCallback, useMediaQuery } from '@mantine/hooks';
import {
  IconAdjustments,
  IconCopy,
  IconDownload,
  IconSearch,
  IconTruck,
} from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { opcoes, useCategorias } from '../../api/cadastros';
import { api, mensagemDeErro } from '../../api/cliente';
import { useFornecedoresReposicao, useListaCompra, useReposicao } from '../../api/reposicao';
import { avisarErro, avisarSucesso, useMutacao } from '../../componentes/avisos';
import { ExigeLoja } from '../../componentes/ExigeLoja';
import { Paginacao } from '../../componentes/Paginacao';
import { usePode, useSessaoAtiva } from '../../sessao/sessao';

const POR_PAGINA = 50;
const SEM_FORNECEDOR = 'NENHUM';

const EXPLICA_CRITERIO: Record<CriterioSugestao, (p: ParametrosReposicaoDto) => string> = {
  MAXIMO: () => 'até o máximo',
  VENDAS: (p) => `${p.diasCobertura} dias de venda + mínimo`,
  MINIMO: () => 'sem vendas: 2 × mínimo',
};

export function Reposicao() {
  const sessao = useSessaoAtiva();
  const [aba, setAba] = useState<'itens' | 'compra'>('itens');
  return (
    <Stack>
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={2}>Reposição</Title>
          <Text size="sm" c="dimmed">
            O que está faltando ou acabando em {sessao.lojaAtiva?.nome ?? 'sua loja'}, e quanto
            comprar.
          </Text>
        </div>
        <SegmentedControl
          value={aba}
          onChange={(v) => setAba(v as typeof aba)}
          data={[
            { value: 'itens', label: 'Itens em falta' },
            { value: 'compra', label: 'Lista de compra' },
          ]}
        />
      </Group>
      <ExigeLoja>{aba === 'itens' ? <ItensEmFalta /> : <ListaDeCompra />}</ExigeLoja>
    </Stack>
  );
}

/* ── Itens em falta ─────────────────────────────────────────────────────── */

function ItensEmFalta() {
  const categorias = useCategorias();
  const grupos = useFornecedoresReposicao();
  const [pagina, setPagina] = useState(1);
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState<SituacaoReposicao | 'TODOS'>('TODOS');
  const [fornecedor, setFornecedor] = useState<string | null>(null);
  const [categoria, setCategoria] = useState<string | null>(null);
  const alterarBusca = useDebouncedCallback((v: string) => {
    setBusca(v);
    setPagina(1);
  }, 300);
  const filtrar =
    <T,>(fn: (v: T) => void) =>
    (v: T) => {
      fn(v);
      setPagina(1);
    };

  const celular = useMediaQuery('(max-width: 48em)');
  const consulta = useReposicao({
    pagina,
    porPagina: POR_PAGINA,
    busca,
    situacao: situacao === 'TODOS' ? undefined : situacao,
    fornecedorId: fornecedor,
    categoriaId: categoria,
  });
  const dados = consulta.data;
  const resumo = dados?.resumo;

  return (
    <Stack>
      <Group align="flex-end" gap="sm">
        <TextInput
          label="Buscar"
          placeholder="Produto, SKU, aparelho…"
          leftSection={<IconSearch size={16} />}
          defaultValue=""
          onChange={(e) => alterarBusca(e.currentTarget.value)}
          w={260}
        />
        <Select
          label="Fornecedor"
          placeholder="Todos"
          clearable
          searchable
          data={[
            ...(grupos.data ?? [])
              .filter((g) => g.fornecedor)
              .map((g) => ({ value: g.fornecedor!.id, label: g.fornecedor!.nome })),
            { value: SEM_FORNECEDOR, label: 'Sem fornecedor' },
          ]}
          value={fornecedor}
          onChange={filtrar(setFornecedor)}
          w={220}
        />
        <Select
          label="Categoria"
          placeholder="Todas"
          clearable
          data={opcoes(categorias.data, [categoria])}
          value={categoria}
          onChange={filtrar(setCategoria)}
          w={200}
        />
        <AjustarCalculo parametros={dados?.parametros} />
      </Group>

      <SegmentedControl
        value={situacao}
        onChange={filtrar((v: string) => setSituacao(v as typeof situacao))}
        data={[
          { value: 'TODOS', label: `Todos (${resumo ? resumo.semEstoque + resumo.baixo : '…'})` },
          { value: 'SEM_ESTOQUE', label: `Sem estoque (${resumo?.semEstoque ?? '…'})` },
          { value: 'BAIXO', label: `Estoque baixo (${resumo?.baixo ?? '…'})` },
        ]}
        style={{ alignSelf: 'flex-start' }}
      />

      {dados && (
        <Text size="sm" c="dimmed">
          Do que acaba primeiro para o que dura mais. Sugestão para {dados.parametros.diasCobertura}{' '}
          dias de venda, pela média dos últimos {dados.parametros.janelaDias} dias.
        </Text>
      )}

      {consulta.isError && <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>}
      {consulta.isLoading && <Loader />}

      {dados && celular && (
        <Stack gap="xs">
          {dados.itens.map((i) => (
            <CartaoItem key={i.variacao.id} item={i} parametros={dados.parametros} />
          ))}
        </Stack>
      )}
      {dados && !celular && (
        <Paper withBorder>
          <Table.ScrollContainer minWidth={900}>
            <Table verticalSpacing="xs" striped highlightOnHover>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Item</Table.Th>
                  <Table.Th ta="right">Saldo</Table.Th>
                  <Table.Th ta="center" style={{ whiteSpace: 'nowrap' }}>
                    Mín. / Máx.
                  </Table.Th>
                  <Table.Th ta="right" style={{ whiteSpace: 'nowrap' }}>
                    Venda por dia
                  </Table.Th>
                  <Table.Th ta="right">Dura</Table.Th>
                  <Table.Th ta="right">Comprar</Table.Th>
                  <Table.Th>Fornecedor</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {dados.itens.map((i) => (
                  <LinhaItem key={i.variacao.id} item={i} parametros={dados.parametros} />
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Paper>
      )}
      {dados?.total === 0 && (
        <Text c="dimmed" ta="center" py="xl">
          {busca || fornecedor || categoria
            ? 'Nenhum item em falta com estes filtros.'
            : 'Nada em falta. Os itens aparecem aqui quando acabam ou chegam ao mínimo.'}
        </Text>
      )}
      {dados && (
        <Paginacao total={dados.total} pagina={pagina} porPagina={POR_PAGINA} aoMudar={setPagina} />
      )}
    </Stack>
  );
}

function LinhaItem({
  item: i,
  parametros,
}: {
  item: ItemReposicaoDto;
  parametros: ParametrosReposicaoDto;
}) {
  return (
    <Table.Tr>
      <Table.Td>
        <Anchor component={Link} to={`/produtos/${i.variacao.produtoId}`} size="sm">
          {i.variacao.descricao}
        </Anchor>
        <Text size="xs" c="dimmed" ff="monospace">
          {i.variacao.sku}
        </Text>
      </Table.Td>
      <Table.Td ta="right">
        <Text
          size="sm"
          fw={600}
          c={i.saldo <= 0 ? 'red' : 'orange.8'}
          title={i.saldo < 0 ? 'Saldo negativo: confira o estoque (inventário)' : undefined}
        >
          {i.saldo}
        </Text>
        {i.saldoOutrasLojas > 0 && (
          <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
            +{i.saldoOutrasLojas} em outras lojas
          </Text>
        )}
      </Table.Td>
      <Table.Td ta="center">
        <Text size="sm" style={{ whiteSpace: 'nowrap' }}>
          {i.minimo ?? '—'} / {i.maximo ?? '—'}
        </Text>
      </Table.Td>
      <Table.Td ta="right">
        <Text size="sm">{i.vendidos > 0 ? i.mediaDiaria.toLocaleString('pt-BR') : '—'}</Text>
        <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
          {i.vendidos} em {i.diasMedia} dias
        </Text>
      </Table.Td>
      <Table.Td ta="right">
        <Dura item={i} />
      </Table.Td>
      <Table.Td ta="right">
        <Text fw={700} c={i.sugestao === 0 ? 'dimmed' : undefined}>
          {i.sugestao}
        </Text>
        <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
          {explicacao(i, parametros)}
        </Text>
      </Table.Td>
      <Table.Td>
        <Text size="sm">{i.fornecedor?.nome ?? '—'}</Text>
        {i.codigoFornecedor && (
          <Text size="xs" c="dimmed">
            cód. {i.codigoFornecedor}
          </Text>
        )}
      </Table.Td>
    </Table.Tr>
  );
}

function explicacao(i: ItemReposicaoDto, parametros: ParametrosReposicaoDto): string {
  return i.sugestao === 0 && i.criterio === 'MINIMO' && !i.minimo
    ? 'sem vendas: defina o mínimo'
    : EXPLICA_CRITERIO[i.criterio](parametros);
}

/** No celular: um cartão por item, com o que comprar à vista. */
function CartaoItem({
  item: i,
  parametros,
}: {
  item: ItemReposicaoDto;
  parametros: ParametrosReposicaoDto;
}) {
  return (
    <Paper withBorder p="sm">
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <div>
          <Anchor component={Link} to={`/produtos/${i.variacao.produtoId}`} size="sm">
            {i.variacao.descricao}
          </Anchor>
          <Text size="xs" c="dimmed" ff="monospace">
            {i.variacao.sku}
          </Text>
        </div>
        <Stack gap={0} align="flex-end">
          <Text size="xs" c="dimmed">
            Comprar
          </Text>
          <Text fw={700} size="lg" c={i.sugestao === 0 ? 'dimmed' : undefined}>
            {i.sugestao}
          </Text>
        </Stack>
      </Group>
      <Group gap="md" mt={6}>
        <Text size="sm" fw={600} c={i.saldo <= 0 ? 'red' : 'orange.8'}>
          Saldo {i.saldo}
        </Text>
        <Text size="sm" c="dimmed">
          mín. {i.minimo ?? '—'} / máx. {i.maximo ?? '—'}
        </Text>
        <Dura item={i} />
      </Group>
      <Text size="xs" c="dimmed" mt={4}>
        {i.vendidos} vendidos em {i.diasMedia} dias · {explicacao(i, parametros)}
        {i.fornecedor ? ` · ${i.fornecedor.nome}` : ''}
        {i.saldoOutrasLojas > 0 ? ` · +${i.saldoOutrasLojas} em outras lojas` : ''}
      </Text>
    </Paper>
  );
}

/** Quantos dias o saldo ainda dura (R4). */
function Dura({ item }: { item: ItemReposicaoDto }) {
  if (item.saldo <= 0) {
    return (
      <Badge color="red" variant="light" title={ROTULOS_SITUACAO_REPOSICAO.SEM_ESTOQUE}>
        Acabou
      </Badge>
    );
  }
  if (item.diasRestantes === null) {
    return (
      <Text size="sm" c="dimmed" title="Sem vendas no período: não dá para prever">
        —
      </Text>
    );
  }
  return (
    <Text size="sm" c={item.diasRestantes <= 7 ? 'orange.8' : undefined} fw={500}>
      {item.diasRestantes === 0
        ? 'menos de 1 dia'
        : `${item.diasRestantes} ${item.diasRestantes === 1 ? 'dia' : 'dias'}`}
    </Text>
  );
}

/** Para o administrador: dias de cobertura e janela da média (configurações da empresa). */
function AjustarCalculo({ parametros }: { parametros: ParametrosReposicaoDto | undefined }) {
  const pode = usePode('empresa.configurar');
  const [aberto, setAberto] = useState(false);
  const [cobertura, setCobertura] = useState<number | string>('');
  const [janela, setJanela] = useState<number | string>('');
  const salvar = useMutacao(
    () =>
      api('/empresa', {
        metodo: 'PATCH',
        corpo: {
          configuracoes: {
            diasCoberturaReposicao: Number(cobertura),
            janelaMediaVendasDias: Number(janela),
          },
        },
      }),
    {
      invalidar: [['reposicao']],
      sucesso: 'Cálculo da sugestão atualizado.',
      aoConcluir: () => setAberto(false),
    },
  );
  if (!pode || !parametros) return null;
  return (
    <>
      <Button
        variant="default"
        leftSection={<IconAdjustments size={16} />}
        onClick={() => {
          setCobertura(parametros.diasCobertura);
          setJanela(parametros.janelaDias);
          setAberto(true);
        }}
      >
        Ajustar cálculo
      </Button>
      <Modal opened={aberto} onClose={() => setAberto(false)} title="Cálculo da sugestão">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            salvar.mutate(undefined);
          }}
        >
          <Stack>
            <NumberInput
              label="Comprar para quantos dias de venda"
              description="Sem máximo definido, a sugestão cobre estes dias no ritmo atual de venda."
              min={1}
              max={365}
              allowDecimal={false}
              value={cobertura}
              onChange={setCobertura}
              required
            />
            <NumberInput
              label="Média de vendas dos últimos (dias)"
              description="Item que chegou há menos tempo usa os dias desde que chegou (no mínimo 7)."
              min={7}
              max={365}
              allowDecimal={false}
              value={janela}
              onChange={setJanela}
              required
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setAberto(false)}>
                Voltar
              </Button>
              <Button type="submit" loading={salvar.isPending}>
                Salvar
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </>
  );
}

/* ── Lista de compra ────────────────────────────────────────────────────── */

function ListaDeCompra() {
  const grupos = useFornecedoresReposicao();
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const chave = (g: GrupoFornecedorReposicaoDto) => g.fornecedor?.id ?? SEM_FORNECEDOR;

  if (grupos.isError) return <Alert color="red">{mensagemDeErro(grupos.error)}</Alert>;
  if (!grupos.data) return <Loader />;
  if (grupos.data.length === 0) {
    return (
      <Text c="dimmed" ta="center" py="xl">
        Nada a comprar agora: nenhum item em falta tem quantidade sugerida.
      </Text>
    );
  }
  const atual = grupos.data.find((g) => chave(g) === escolhido);
  return (
    <Stack>
      <Text size="sm" c="dimmed">
        Itens com quantidade sugerida, separados pelo fornecedor principal do produto (ou o da
        última entrada). Escolha um fornecedor para montar o pedido.
      </Text>
      <SimpleGrid cols={{ base: 1, xs: 2, md: 3 }}>
        {grupos.data.map((g) => (
          <UnstyledButton key={chave(g)} onClick={() => setEscolhido(chave(g))}>
            <Paper
              withBorder
              p="sm"
              h="100%"
              bg={chave(g) === escolhido ? 'blue.0' : undefined}
              style={{
                borderColor: chave(g) === escolhido ? 'var(--mantine-color-blue-5)' : undefined,
              }}
            >
              <Group gap="xs" wrap="nowrap">
                <IconTruck size={18} />
                <Text fw={600} truncate>
                  {g.fornecedor?.nome ?? 'Sem fornecedor'}
                </Text>
              </Group>
              <Text size="sm" mt={4}>
                {g.itens} {g.itens === 1 ? 'item' : 'itens'} · {g.unidades}{' '}
                {g.unidades === 1 ? 'unidade' : 'unidades'}
              </Text>
              {g.valorEstimado !== null && (
                <Text size="sm" c="dimmed">
                  ≈ {formatarPreco(g.valorEstimado)}
                  {g.itensSemCusto > 0 && ` (${g.itensSemCusto} sem custo)`}
                </Text>
              )}
            </Paper>
          </UnstyledButton>
        ))}
      </SimpleGrid>
      {atual && <Pedido key={chave(atual)} fornecedorId={chave(atual)} />}
    </Stack>
  );
}

function Pedido({ fornecedorId }: { fornecedorId: string }) {
  const lista = useListaCompra(fornecedorId);
  const [quantidades, setQuantidades] = useState<Record<string, number | string>>({});

  if (lista.isError) return <Alert color="red">{mensagemDeErro(lista.error)}</Alert>;
  if (!lista.data) return <Loader />;
  const { fornecedor, itens } = lista.data;
  const quantidade = (i: ItemReposicaoDto) => {
    const v = quantidades[i.variacao.id];
    return v === undefined ? i.sugestao : v === '' ? 0 : Number(v);
  };
  const unidades = itens.reduce((s, i) => s + quantidade(i), 0);
  const comCusto = itens.some((i) => i.ultimoCusto !== null);
  const valor = Math.round(itens.reduce((s, i) => s + (i.ultimoCusto ?? 0) * quantidade(i), 0));
  const linhas = itens.map((i) => ({
    quantidade: quantidade(i),
    descricao: i.variacao.descricao,
    sku: i.variacao.sku,
    codigoFornecedor: i.codigoFornecedor,
  }));
  const nome = fornecedor?.nome ?? null;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(textoPedido(nome, linhas));
      avisarSucesso('Pedido copiado. É só colar na conversa com o fornecedor.');
    } catch (e) {
      avisarErro(e);
    }
  };

  return (
    <Paper withBorder p="md">
      <Group justify="space-between" align="flex-start" mb="sm">
        <div>
          <Title order={4}>{nome ? `Pedido para ${nome}` : 'Itens sem fornecedor'}</Title>
          {fornecedor && (fornecedor.whatsapp || fornecedor.telefone || fornecedor.email) && (
            <Text size="sm" c="dimmed">
              {[
                fornecedor.whatsapp && `WhatsApp ${fornecedor.whatsapp}`,
                fornecedor.telefone && `Tel. ${fornecedor.telefone}`,
                fornecedor.email,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          )}
        </div>
        <Group gap="xs">
          <Button
            variant="default"
            leftSection={<IconCopy size={16} />}
            onClick={copiar}
            disabled={unidades === 0}
          >
            Copiar pedido
          </Button>
          <Button
            variant="default"
            leftSection={<IconDownload size={16} />}
            onClick={() => baixarPlanilha(nome, itens, quantidade)}
            disabled={unidades === 0}
          >
            Baixar planilha
          </Button>
        </Group>
      </Group>
      <Table.ScrollContainer minWidth={760}>
        <Table verticalSpacing="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={110}>Comprar</Table.Th>
              <Table.Th>Item</Table.Th>
              <Table.Th>Cód. fornecedor</Table.Th>
              <Table.Th ta="right">Saldo</Table.Th>
              {comCusto && <Table.Th ta="right">Último custo</Table.Th>}
              {comCusto && <Table.Th ta="right">Subtotal</Table.Th>}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {itens.map((i) => (
              <Table.Tr key={i.variacao.id} opacity={quantidade(i) === 0 ? 0.5 : 1}>
                <Table.Td>
                  <NumberInput
                    aria-label={`Comprar ${i.variacao.sku}`}
                    size="xs"
                    min={0}
                    max={100000}
                    allowDecimal={false}
                    allowNegative={false}
                    value={quantidades[i.variacao.id] ?? i.sugestao}
                    onChange={(v) => setQuantidades((q) => ({ ...q, [i.variacao.id]: v }))}
                  />
                </Table.Td>
                <Table.Td>
                  <Text size="sm">{i.variacao.descricao}</Text>
                  <Text size="xs" c="dimmed" ff="monospace">
                    {i.variacao.sku}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Text size="sm">{i.codigoFornecedor ?? '—'}</Text>
                </Table.Td>
                <Table.Td ta="right">
                  <Text size="sm">{i.saldo}</Text>
                </Table.Td>
                {comCusto && (
                  <Table.Td ta="right">
                    <Text size="sm">
                      {i.ultimoCusto !== null ? formatarPreco(Math.round(i.ultimoCusto)) : '—'}
                    </Text>
                  </Table.Td>
                )}
                {comCusto && (
                  <Table.Td ta="right">
                    <Text size="sm">
                      {i.ultimoCusto !== null
                        ? formatarPreco(Math.round(i.ultimoCusto * quantidade(i)))
                        : '—'}
                    </Text>
                  </Table.Td>
                )}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      <Group justify="flex-end" mt="sm" gap="lg">
        <Text data-testid="unidades-pedido">
          {unidades} {unidades === 1 ? 'unidade' : 'unidades'}
        </Text>
        {comCusto && (
          <Text fw={700}>
            ≈ {formatarPreco(valor)}{' '}
            <Text span size="xs" c="dimmed" fw={400}>
              pelo último custo
            </Text>
          </Text>
        )}
      </Group>
    </Paper>
  );
}

/** Planilha (CSV com ";" e acentos, que o Excel abre direto) com as quantidades da tela. */
function baixarPlanilha(
  fornecedor: string | null,
  itens: ItemReposicaoDto[],
  quantidade: (i: ItemReposicaoDto) => number,
) {
  const campo = (v: string | number | null) => {
    const texto = v === null ? '' : String(v);
    return /[";\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
  };
  const linhas = [
    ['Quantidade', 'Código do fornecedor', 'SKU', 'Item', 'Saldo na loja'],
    ...itens
      .filter((i) => quantidade(i) > 0)
      .map((i) => [
        quantidade(i),
        i.codigoFornecedor,
        i.variacao.sku,
        i.variacao.descricao,
        i.saldo,
      ]),
  ];
  const csv =
    String.fromCharCode(0xfeff) + linhas.map((l) => l.map(campo).join(';')).join('\r\n') + '\r\n';
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `pedido-${(fornecedor ?? 'sem-fornecedor')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .toLowerCase()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
