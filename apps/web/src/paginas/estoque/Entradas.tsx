import {
  type EntradaDto,
  type EntradaResumoDto,
  formatarPreco,
  lerPreco,
  type Pagina,
  type StatusDocumento,
} from '@loja/shared';
import {
  Alert,
  Anchor,
  Button,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { IconPlus, IconTag } from '@tabler/icons-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useFornecedoresOpcoes } from '../../api/cadastros';
import { api, mensagemDeErro } from '../../api/cliente';
import { CONSULTAS_ESTOQUE, dataHora, dataSimples } from '../../api/estoque';
import { useMandarParaEtiquetas } from '../../api/etiquetas';
import { avisarErro, avisarSucesso } from '../../componentes/avisos';
import { ModalCancelar, SeloStatus, useAutorizacaoNegativo } from '../../componentes/documentos';
import { ExigeLoja } from '../../componentes/ExigeLoja';
import { Paginacao } from '../../componentes/Paginacao';
import { SeletorItem } from '../../componentes/SeletorItem';
import { usePode } from '../../sessao/sessao';
import { adicionarItem, erroNosItens, ItensDocumento, type LinhaItem } from './ItensDocumento';

const POR_PAGINA = 30;

export function Entradas() {
  const navegar = useNavigate();
  // Quem movimenta estoque vê o custo; o vendedor consulta a entrada sem valores.
  const pode = usePode('estoque.movimentar');
  const [pagina, setPagina] = useState(1);
  const [status, setStatus] = useState<'' | StatusDocumento>('');
  const consulta = useQuery({
    queryKey: ['entradas', pagina, status],
    queryFn: () =>
      api<Pagina<EntradaResumoDto>>('/entradas', {
        consulta: { pagina, porPagina: POR_PAGINA, status },
      }),
    placeholderData: keepPreviousData,
  });
  return (
    <ExigeLoja>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Entradas</Title>
          {pode && (
            <Button
              component={Link}
              to="/estoque/entradas/nova"
              leftSection={<IconPlus size={16} />}
            >
              Nova entrada
            </Button>
          )}
        </Group>
        <Text c="dimmed" size="sm">
          Mercadoria que chegou (compra de fornecedor). Cada entrada soma ao estoque da loja e
          atualiza o custo médio.
        </Text>
        <SegmentedControl
          w="fit-content"
          value={status}
          onChange={(v) => {
            setStatus(v as typeof status);
            setPagina(1);
          }}
          data={[
            { value: '', label: 'Todas' },
            { value: 'CONFIRMADA', label: 'Confirmadas' },
            { value: 'CANCELADA', label: 'Canceladas' },
          ]}
        />
        {consulta.isError ? (
          <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>
        ) : (
          <Paper withBorder>
            <Table.ScrollContainer minWidth={760}>
              <Table highlightOnHover verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Nº</Table.Th>
                    <Table.Th>Data</Table.Th>
                    <Table.Th>Fornecedor</Table.Th>
                    <Table.Th>Nota fiscal</Table.Th>
                    <Table.Th ta="right">Itens</Table.Th>
                    {pode && <Table.Th ta="right">Valor</Table.Th>}
                    <Table.Th>Situação</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {consulta.data?.itens.map((e) => (
                    <Table.Tr
                      key={e.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => navegar(`/estoque/entradas/${e.id}`)}
                    >
                      <Table.Td>{e.numero}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{dataHora(e.criadoEm)}</Text>
                        <Text size="xs" c="dimmed">
                          {e.criadoPor.nome}
                        </Text>
                      </Table.Td>
                      <Table.Td>{e.fornecedor?.nome ?? '—'}</Table.Td>
                      <Table.Td>
                        {e.numeroNf ?? '—'}
                        {e.dataDocumento && (
                          <Text size="xs" c="dimmed">
                            {dataSimples(e.dataDocumento)}
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td ta="right">
                        {e.quantidadeItens} · {e.quantidadeUnidades} un.
                      </Table.Td>
                      {pode && (
                        <Table.Td ta="right">
                          {e.valorTotal === null ? '—' : formatarPreco(e.valorTotal)}
                        </Table.Td>
                      )}
                      <Table.Td>
                        <SeloStatus status={e.status} />
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            {consulta.isPending && <Loader m="md" size="sm" />}
            {consulta.data?.total === 0 && (
              <Text c="dimmed" ta="center" py="xl">
                Nenhuma entrada registrada.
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
    </ExigeLoja>
  );
}

export function EntradaNova() {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const fornecedores = useFornecedoresOpcoes();
  const [fornecedorId, setFornecedorId] = useState<string | null>(null);
  const [numeroNf, setNumeroNf] = useState('');
  const [dataDocumento, setDataDocumento] = useState('');
  const [observacao, setObservacao] = useState('');
  const [linhas, setLinhas] = useState<LinhaItem[]>([]);
  const [enviando, setEnviando] = useState(false);

  const salvar = async () => {
    const erro = erroNosItens(linhas, true);
    if (erro) return avisarErro(new Error(erro));
    setEnviando(true);
    try {
      const entrada = await api<EntradaDto>('/entradas', {
        metodo: 'POST',
        corpo: {
          fornecedorId,
          numeroNf,
          dataDocumento: dataDocumento || null,
          observacao,
          itens: linhas.map((l) => ({
            variacaoId: l.item.id,
            quantidade: l.quantidade,
            custoUnitario: lerPreco(l.custo),
          })),
        },
      });
      await Promise.all(
        CONSULTAS_ESTOQUE.map((queryKey) => cliente.invalidateQueries({ queryKey })),
      );
      avisarSucesso(`Entrada ${entrada.numero} registrada.`);
      navegar(`/estoque/entradas/${entrada.id}`);
    } catch (e) {
      avisarErro(e);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <ExigeLoja>
      <Stack>
        <Anchor component={Link} to="/estoque/entradas" size="sm">
          ← Entradas
        </Anchor>
        <Title order={2}>Nova entrada</Title>
        <Paper withBorder p="md">
          <SimpleGrid cols={{ base: 1, sm: 3 }}>
            <Select
              label="Fornecedor"
              placeholder="Opcional"
              clearable
              searchable
              data={(fornecedores.data?.itens ?? []).map((f) => ({
                value: f.id,
                label: f.nomeFantasia ?? f.razaoSocial,
              }))}
              value={fornecedorId}
              onChange={setFornecedorId}
            />
            <TextInput
              label="Nº da nota fiscal"
              placeholder="Opcional"
              maxLength={20}
              value={numeroNf}
              onChange={(e) => setNumeroNf(e.currentTarget.value)}
            />
            <TextInput
              label="Data da nota"
              type="date"
              value={dataDocumento}
              onChange={(e) => setDataDocumento(e.currentTarget.value)}
            />
          </SimpleGrid>
        </Paper>
        <Paper withBorder p="md">
          <Stack>
            <SeletorItem
              rotulo="Adicionar item"
              autoFocus
              aoEscolher={(item) => setLinhas((atual) => adicionarItem(atual, item))}
            />
            <ItensDocumento linhas={linhas} aoMudar={setLinhas} comCusto />
          </Stack>
        </Paper>
        <Textarea
          label="Observação"
          maxLength={500}
          autosize
          minRows={2}
          value={observacao}
          onChange={(e) => setObservacao(e.currentTarget.value)}
        />
        <Group justify="flex-end">
          <Button variant="default" component={Link} to="/estoque/entradas">
            Descartar
          </Button>
          <Button disabled={linhas.length === 0} loading={enviando} onClick={() => void salvar()}>
            Confirmar entrada
          </Button>
        </Group>
      </Stack>
    </ExigeLoja>
  );
}

export function EntradaDetalhe() {
  const { id } = useParams<{ id: string }>();
  const cliente = useQueryClient();
  const pode = usePode('estoque.movimentar');
  const podeEtiquetas = usePode('etiquetas.imprimir');
  const mandarParaEtiquetas = useMandarParaEtiquetas();
  const [cancelando, setCancelando] = useState(false);
  const motivo = useRef('');
  const consulta = useQuery({
    queryKey: ['entradas', 'detalhe', id],
    queryFn: () => api<EntradaDto>(`/entradas/${id}`),
  });
  const cancelamento = useAutorizacaoNegativo(
    (autorizarNegativo) =>
      api<EntradaDto>(`/entradas/${id}/cancelar`, {
        metodo: 'POST',
        corpo: { motivo: motivo.current, autorizarNegativo },
      }),
    async (entrada) => {
      setCancelando(false);
      await Promise.all(
        CONSULTAS_ESTOQUE.map((queryKey) => cliente.invalidateQueries({ queryKey })),
      );
      avisarSucesso(`Entrada ${entrada.numero} cancelada.`);
    },
  );

  if (consulta.isPending) return <Loader />;
  if (consulta.isError) return <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>;
  const e = consulta.data;
  // O servidor só manda o custo para quem movimenta estoque.
  const comCusto = e.valorTotal !== null;
  return (
    <Stack>
      <Anchor component={Link} to="/estoque/entradas" size="sm">
        ← Entradas
      </Anchor>
      <Group justify="space-between">
        <Group gap="sm">
          <Title order={2}>Entrada {e.numero}</Title>
          <SeloStatus status={e.status} />
        </Group>
        <Group gap="sm">
          {podeEtiquetas && e.status === 'CONFIRMADA' && (
            <Button
              variant="light"
              leftSection={<IconTag size={16} />}
              onClick={() =>
                mandarParaEtiquetas(
                  e.itens.map((i) => ({ variacaoId: i.variacao.id, quantidade: i.quantidade })),
                )
              }
            >
              Imprimir etiquetas
            </Button>
          )}
          {pode && e.status === 'CONFIRMADA' && (
            <Button variant="default" color="red" onClick={() => setCancelando(true)}>
              Cancelar entrada
            </Button>
          )}
        </Group>
      </Group>
      {e.cancelamento && (
        <Alert color="gray" title="Entrada cancelada">
          Por {e.cancelamento.por.nome} em {dataHora(e.cancelamento.em)}: {e.cancelamento.motivo}
        </Alert>
      )}
      <Paper withBorder p="md">
        <SimpleGrid cols={{ base: 2, sm: 4 }}>
          <Campo rotulo="Fornecedor" valor={e.fornecedor?.nome ?? '—'} />
          <Campo
            rotulo="Nota fiscal"
            valor={
              [e.numeroNf, e.dataDocumento && dataSimples(e.dataDocumento)]
                .filter(Boolean)
                .join(' · ') || '—'
            }
          />
          <Campo rotulo="Registrada" valor={`${dataHora(e.criadoEm)} · ${e.criadoPor.nome}`} />
          {e.valorTotal !== null && (
            <Campo rotulo="Valor total" valor={formatarPreco(e.valorTotal)} />
          )}
        </SimpleGrid>
        {e.observacao && (
          <Text size="sm" mt="sm">
            {e.observacao}
          </Text>
        )}
      </Paper>
      <Paper withBorder>
        <Table.ScrollContainer minWidth={comCusto ? 600 : 520}>
          <Table verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Item</Table.Th>
                <Table.Th ta="right">Quantidade</Table.Th>
                {comCusto && <Table.Th ta="right">Custo unitário</Table.Th>}
                {comCusto && <Table.Th ta="right">Total</Table.Th>}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {e.itens.map((i) => (
                <Table.Tr key={i.id}>
                  <Table.Td>
                    <Anchor component={Link} to={`/produtos/${i.variacao.produtoId}`} size="sm">
                      {i.variacao.descricao}
                    </Anchor>
                    <Text size="xs" c="dimmed" ff="monospace">
                      {i.variacao.sku}
                    </Text>
                  </Table.Td>
                  <Table.Td ta="right">{i.quantidade}</Table.Td>
                  {comCusto && (
                    <Table.Td ta="right">
                      {i.custoUnitario === null ? '—' : formatarPreco(i.custoUnitario)}
                    </Table.Td>
                  )}
                  {comCusto && (
                    <Table.Td ta="right">
                      {i.total === null ? '—' : formatarPreco(i.total)}
                    </Table.Td>
                  )}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Paper>
      <ModalCancelar
        aberto={cancelando}
        titulo={`Cancelar entrada ${e.numero}`}
        aviso="Os itens saem do estoque e o custo médio volta ao que era sem esta entrada. A entrada fica no histórico como cancelada."
        aoFechar={() => setCancelando(false)}
        enviando={cancelamento.enviando}
        aoConfirmar={(m) => {
          motivo.current = m;
          void cancelamento.executar();
        }}
      />
      {cancelamento.modal}
    </Stack>
  );
}

export function Campo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {rotulo}
      </Text>
      <Text size="sm">{valor}</Text>
    </div>
  );
}
