import {
  type InventarioDto,
  type InventarioResumoDto,
  type ItemInventarioDto,
  lerPreco,
  type Pagina,
  QUANTIDADE_MAXIMA,
} from '@loja/shared';
import {
  ActionIcon,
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
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, mensagemDeErro } from '../../api/cliente';
import { comSinal, CONSULTAS_ESTOQUE, dataHora, type ItemEscolhido } from '../../api/estoque';
import { avisarErro, avisarSucesso, useMutacao } from '../../componentes/avisos';
import { SeloStatus } from '../../componentes/documentos';
import { ExigeLoja } from '../../componentes/ExigeLoja';
import { Paginacao } from '../../componentes/Paginacao';
import { textoPreco } from '../../componentes/preco';
import { SeletorItem } from '../../componentes/SeletorItem';
import { usePode } from '../../sessao/sessao';

const POR_PAGINA = 30;

export function Inventarios() {
  const navegar = useNavigate();
  const pode = usePode('estoque.movimentar');
  const [pagina, setPagina] = useState(1);
  const [novo, setNovo] = useState(false);
  const [descricao, setDescricao] = useState('');
  const consulta = useQuery({
    queryKey: ['inventarios', pagina],
    queryFn: () =>
      api<Pagina<InventarioResumoDto>>('/inventarios', {
        consulta: { pagina, porPagina: POR_PAGINA },
      }),
    placeholderData: keepPreviousData,
  });
  const criar = useMutacao(
    () => api<InventarioDto>('/inventarios', { metodo: 'POST', corpo: { descricao } }),
    {
      invalidar: [['inventarios']],
      aoConcluir: (inv) => navegar(`/estoque/inventarios/${inv.id}`),
    },
  );

  return (
    <ExigeLoja>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Inventários</Title>
          {pode && (
            <Button leftSection={<IconPlus size={16} />} onClick={() => setNovo(true)}>
              Novo inventário
            </Button>
          )}
        </Group>
        <Text c="dimmed" size="sm">
          Contagem do que existe de fato na loja. Pode ser parcial (uma vitrine, uma categoria): ao
          finalizar, só os itens contados têm o saldo corrigido.
        </Text>
        {consulta.isError ? (
          <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>
        ) : (
          <Paper withBorder>
            <Table.ScrollContainer minWidth={640}>
              <Table highlightOnHover verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Nº</Table.Th>
                    <Table.Th>Descrição</Table.Th>
                    <Table.Th>Aberto em</Table.Th>
                    <Table.Th ta="right">Itens contados</Table.Th>
                    <Table.Th>Situação</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {consulta.data?.itens.map((i) => (
                    <Table.Tr
                      key={i.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => navegar(`/estoque/inventarios/${i.id}`)}
                    >
                      <Table.Td>{i.numero}</Table.Td>
                      <Table.Td>
                        {i.descricao ?? '—'}
                        {i.origem === 'IMPORTACAO' && (
                          <Badge ml="xs" size="xs" variant="outline">
                            planilha
                          </Badge>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{dataHora(i.criadoEm)}</Text>
                        <Text size="xs" c="dimmed">
                          {i.criadoPor.nome}
                        </Text>
                      </Table.Td>
                      <Table.Td ta="right">{i.quantidadeItens}</Table.Td>
                      <Table.Td>
                        <SeloStatus status={i.status} />
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            {consulta.isPending && <Loader m="md" size="sm" />}
            {consulta.data?.total === 0 && (
              <Text c="dimmed" ta="center" py="xl">
                Nenhum inventário ainda.
              </Text>
            )}
          </Paper>
        )}
        {consulta.data && (
          <Paginacao
            total={consulta.data.total}
            pagina={pagina}
            porPagina={POR_PAGINA}
            aoMudar={setPagina}
          />
        )}
      </Stack>
      <Modal opened={novo} onClose={() => setNovo(false)} title="Novo inventário">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            criar.mutate(undefined);
          }}
        >
          <Stack>
            <TextInput
              label="Descrição"
              placeholder="Ex.: vitrine das capinhas, contagem geral"
              maxLength={120}
              value={descricao}
              onChange={(e) => setDescricao(e.currentTarget.value)}
              data-autofocus
            />
            <Button type="submit" loading={criar.isPending}>
              Abrir e começar a contar
            </Button>
          </Stack>
        </form>
      </Modal>
    </ExigeLoja>
  );
}

export function InventarioDetalhe() {
  const { id } = useParams<{ id: string }>();
  const cliente = useQueryClient();
  const pode = usePode('estoque.movimentar');
  const [confirmar, setConfirmar] = useState<'finalizar' | 'cancelar' | null>(null);
  const [filtro, setFiltro] = useState<'todos' | 'diferenca'>('todos');
  const chave = ['inventarios', 'detalhe', id];
  const consulta = useQuery({
    queryKey: chave,
    queryFn: () => api<InventarioDto>(`/inventarios/${id}`),
  });
  const atualizar = (inv: InventarioDto) => cliente.setQueryData(chave, inv);

  const contar = async (
    itens: { variacaoId: string; quantidade: number; custoUnitario?: number | null }[],
    modo: 'SOMAR' | 'DEFINIR',
  ) => {
    try {
      atualizar(
        await api<InventarioDto>(`/inventarios/${id}/itens`, {
          metodo: 'PUT',
          corpo: { modo, itens },
        }),
      );
    } catch (e) {
      avisarErro(e);
    }
  };
  const remover = useMutacao(
    (variacaoId: string) =>
      api<InventarioDto>(`/inventarios/${id}/itens/${variacaoId}`, { metodo: 'DELETE' }),
    { aoConcluir: atualizar },
  );
  const encerrar = useMutacao(
    (acao: 'finalizar' | 'cancelar') =>
      api<InventarioDto>(`/inventarios/${id}/${acao}`, { metodo: 'POST' }),
    {
      invalidar: CONSULTAS_ESTOQUE,
      aoConcluir: (inv) => {
        setConfirmar(null);
        atualizar(inv);
        avisarSucesso(
          inv.status === 'FINALIZADO'
            ? `Inventário ${inv.numero} finalizado: os saldos foram ajustados.`
            : `Inventário ${inv.numero} cancelado.`,
        );
      },
    },
  );

  if (consulta.isPending) return <Loader />;
  if (consulta.isError) return <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>;
  const inv = consulta.data;
  const aberto = inv.status === 'ABERTO' && pode;
  const itens = filtro === 'diferenca' ? inv.itens.filter((i) => i.diferenca !== 0) : inv.itens;
  const sobras = inv.itens.reduce((s, i) => s + Math.max(0, i.diferenca), 0);
  const faltas = inv.itens.reduce((s, i) => s + Math.max(0, -i.diferenca), 0);

  return (
    <ExigeLoja>
      <Stack>
        <Anchor component={Link} to="/estoque/inventarios" size="sm">
          ← Inventários
        </Anchor>
        <Group justify="space-between">
          <div>
            <Group gap="sm">
              <Title order={2}>Inventário {inv.numero}</Title>
              <SeloStatus status={inv.status} />
            </Group>
            <Text c="dimmed" size="sm">
              {[
                inv.descricao,
                `aberto em ${dataHora(inv.criadoEm)} por ${inv.criadoPor.nome}`,
                inv.finalizadoEm &&
                  `finalizado em ${dataHora(inv.finalizadoEm)}${inv.finalizadoPor ? ` por ${inv.finalizadoPor.nome}` : ''}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </div>
          {aberto && (
            <Group>
              <Button variant="default" onClick={() => setConfirmar('cancelar')}>
                Cancelar inventário
              </Button>
              <Button disabled={inv.itens.length === 0} onClick={() => setConfirmar('finalizar')}>
                Finalizar
              </Button>
            </Group>
          )}
        </Group>

        {aberto && (
          <Paper withBorder p="md">
            <SeletorItem
              rotulo="Contar item (cada leitura soma 1)"
              autoFocus
              aoEscolher={(item: ItemEscolhido) =>
                void contar([{ variacaoId: item.id, quantidade: 1 }], 'SOMAR')
              }
            />
          </Paper>
        )}

        <Group justify="space-between">
          <SegmentedControl
            value={filtro}
            onChange={(v) => setFiltro(v as typeof filtro)}
            data={[
              { value: 'todos', label: `Contados (${inv.itens.length})` },
              { value: 'diferenca', label: `Com diferença (${inv.itensComDiferenca})` },
            ]}
          />
          <Text size="sm" c="dimmed">
            Sobram {sobras} · faltam {faltas} unidades
          </Text>
        </Group>

        <Paper withBorder>
          <Table.ScrollContainer minWidth={aberto ? 760 : 600}>
            <Table verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Item</Table.Th>
                  <Table.Th ta="right">
                    {inv.status === 'FINALIZADO' ? 'Sistema (antes)' : 'Sistema'}
                  </Table.Th>
                  <Table.Th w={aberto ? 120 : undefined} ta={aberto ? undefined : 'right'}>
                    Contado
                  </Table.Th>
                  <Table.Th ta="right">Diferença</Table.Th>
                  {aberto && <Table.Th w={130}>Custo (se sobrar)</Table.Th>}
                  {aberto && <Table.Th w={40} />}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {itens.map((i) => (
                  <LinhaContagem
                    key={i.variacao.id}
                    item={i}
                    editavel={aberto}
                    aoContar={(quantidade, custoUnitario) =>
                      void contar(
                        [{ variacaoId: i.variacao.id, quantidade, custoUnitario }],
                        'DEFINIR',
                      )
                    }
                    aoRemover={() => remover.mutate(i.variacao.id)}
                  />
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          {itens.length === 0 && (
            <Text c="dimmed" ta="center" py="xl" size="sm">
              {inv.itens.length === 0 ? 'Nenhum item contado ainda.' : 'Nenhuma diferença.'}
            </Text>
          )}
        </Paper>
      </Stack>

      <Modal
        opened={confirmar !== null}
        onClose={() => setConfirmar(null)}
        title={confirmar === 'finalizar' ? 'Finalizar inventário' : 'Cancelar inventário'}
      >
        <Stack>
          {confirmar === 'finalizar' ? (
            <>
              <Text size="sm">
                O saldo de cada item contado passa a ser a quantidade contada. Itens que não foram
                contados não mudam.
              </Text>
              <Text size="sm">
                {inv.itens.length} itens contados · {inv.itensComDiferenca} com diferença (sobram{' '}
                {sobras}, faltam {faltas} unidades).
              </Text>
              <Text size="xs" c="dimmed">
                Se houver venda ou entrada destes itens até agora, a diferença é calculada sobre o
                saldo do momento em que você finalizar.
              </Text>
            </>
          ) : (
            <Text size="sm">A contagem é descartada e nada muda no estoque.</Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirmar(null)}>
              Voltar
            </Button>
            <Button
              color={confirmar === 'cancelar' ? 'red' : undefined}
              loading={encerrar.isPending}
              onClick={() => confirmar && encerrar.mutate(confirmar)}
            >
              {confirmar === 'finalizar' ? 'Finalizar e ajustar saldos' : 'Cancelar inventário'}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </ExigeLoja>
  );
}

function LinhaContagem({
  item,
  editavel,
  aoContar,
  aoRemover,
}: {
  item: ItemInventarioDto;
  editavel: boolean;
  aoContar: (quantidade: number, custoUnitario: number | null) => void;
  aoRemover: () => void;
}) {
  // Edição local; grava ao sair do campo (ou Enter).
  const [quantidade, setQuantidade] = useState<number | string>(item.quantidadeContada);
  const [custo, setCusto] = useState(textoPreco(item.custoUnitario));
  const [anterior, setAnterior] = useState(item);
  if (anterior !== item) {
    setAnterior(item);
    setQuantidade(item.quantidadeContada);
    setCusto(textoPreco(item.custoUnitario));
  }
  const gravar = () => {
    const q = Number(quantidade);
    const c = custo.trim() === '' ? null : lerPreco(custo);
    if (!Number.isInteger(q) || q < 0 || q > QUANTIDADE_MAXIMA) {
      setQuantidade(item.quantidadeContada);
      return avisarErro(new Error('Quantidade inválida: use um número inteiro de 0 a 100.000.'));
    }
    if (custo.trim() !== '' && c === null) {
      return avisarErro(new Error('Custo inválido (ex.: 12,50).'));
    }
    if (q !== item.quantidadeContada || c !== item.custoUnitario) aoContar(q, c);
  };
  const cor = item.diferenca > 0 ? 'teal' : item.diferenca < 0 ? 'red' : 'dimmed';
  return (
    <Table.Tr>
      <Table.Td>
        <Text size="sm">{item.variacao.descricao}</Text>
        <Text size="xs" c="dimmed" ff="monospace">
          {item.variacao.sku}
        </Text>
      </Table.Td>
      <Table.Td ta="right">{item.quantidadeSistema}</Table.Td>
      <Table.Td ta={editavel ? undefined : 'right'}>
        {editavel ? (
          <NumberInput
            aria-label={`Contado de ${item.variacao.sku}`}
            size="xs"
            min={0}
            max={QUANTIDADE_MAXIMA}
            allowDecimal={false}
            allowNegative={false}
            value={quantidade}
            onChange={setQuantidade}
            onBlur={gravar}
            onKeyDown={(e) => e.key === 'Enter' && gravar()}
          />
        ) : (
          item.quantidadeContada
        )}
      </Table.Td>
      <Table.Td ta="right">
        <Text size="sm" c={cor} fw={item.diferenca !== 0 ? 600 : undefined}>
          {comSinal(item.diferenca)}
        </Text>
      </Table.Td>
      {editavel && (
        <Table.Td>
          <TextInput
            aria-label={`Custo de ${item.variacao.sku}`}
            size="xs"
            placeholder="custo médio"
            leftSection={<Text size="xs">R$</Text>}
            value={custo}
            onChange={(e) => setCusto(e.currentTarget.value)}
            onBlur={gravar}
            disabled={item.diferenca <= 0}
          />
        </Table.Td>
      )}
      {editavel && (
        <Table.Td>
          <ActionIcon
            variant="subtle"
            color="red"
            aria-label={`Tirar ${item.variacao.sku} da contagem`}
            onClick={aoRemover}
          >
            <IconTrash size={16} />
          </ActionIcon>
        </Table.Td>
      )}
    </Table.Tr>
  );
}
