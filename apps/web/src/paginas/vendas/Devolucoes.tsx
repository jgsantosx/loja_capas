import {
  type DestinoDevolucao,
  DESTINOS_DEVOLUCAO,
  type DevolucaoDto,
  formatarPreco,
  type ListaDevolucoesDto,
  type Restituicao,
  ROTULOS_DESTINO_DEVOLUCAO,
  ROTULOS_RESTITUICAO,
  STATUS_DOCUMENTO,
  type StatusDocumento,
  valorDaDevolucao,
  type VendaDto,
} from '@loja/shared';
import {
  Alert,
  Anchor,
  Autocomplete,
  Button,
  Checkbox,
  Group,
  Loader,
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
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconArrowBackUp, IconCash } from '@tabler/icons-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, mensagemDeErro } from '../../api/cliente';
import { CONSULTAS_ESTOQUE, dataHora } from '../../api/estoque';
import { useParametrosVenda } from '../../api/vendas';
import { useOperacaoAutorizada } from '../../componentes/autorizacao';
import { avisarSucesso } from '../../componentes/avisos';
import { ModalCancelar, SeloStatus, useAutorizacaoNegativo } from '../../componentes/documentos';
import { ExigeLoja } from '../../componentes/ExigeLoja';
import { Paginacao } from '../../componentes/Paginacao';
import { usePode } from '../../sessao/sessao';
import { Campo } from '../estoque/Entradas';

const MOTIVOS_COMUNS = [
  'Não serviu no aparelho',
  'Modelo errado',
  'Cor errada',
  'Defeito',
  'Cliente desistiu',
];

const ROTULOS_STATUS: Record<StatusDocumento, string> = {
  CONFIRMADA: 'Confirmadas',
  CANCELADA: 'Canceladas',
};

/** Restituição em uma linha: "Vale-troca (saldo R$ 10,00)" ou "Dinheiro". */
function textoRestituicao(d: {
  valorVale: number;
  saldoVale: number;
  valorReembolso: number;
  formaReembolso: { nome: string } | null;
  status: StatusDocumento;
}): string {
  const partes: string[] = [];
  if (d.valorVale > 0) {
    partes.push(
      d.status === 'CONFIRMADA' ? `Vale-troca · saldo ${formatarPreco(d.saldoVale)}` : 'Vale-troca',
    );
  }
  if (d.valorReembolso > 0) partes.push(d.formaReembolso?.nome ?? 'Dinheiro');
  return partes.join(' + ') || '—';
}

/* ── Registrar a devolução (a partir da venda) ─────────────────────────── */

interface Escolha {
  quantidade: number;
  destino: DestinoDevolucao;
}

export function DevolverVenda() {
  const { id } = useParams();
  const cliente = useQueryClient();
  const parametros = useParametrosVenda();
  const podeReembolsar = usePode('vendas.reembolsar');
  const celular = useMediaQuery('(max-width: 48em)');
  const consulta = useQuery({
    queryKey: ['vendas', 'detalhe', id],
    queryFn: () => api<VendaDto>(`/vendas/${id}`),
  });
  const [escolhas, setEscolhas] = useState<Record<string, Escolha>>({});
  const [motivo, setMotivo] = useState('');
  const [restituicao, setRestituicao] = useState<Restituicao>('VALE');
  const [forma, setForma] = useState<string | null>(null);
  // Chave de idempotência: o mesmo pedido duas vezes grava uma devolução só.
  const chave = useRef(crypto.randomUUID());
  const [feita, setFeita] = useState<DevolucaoDto | null>(null);

  const v = consulta.data;
  const linhas = (v?.itens ?? []).map((i) => {
    const resta = i.quantidade - i.quantidadeDevolvida;
    const e = escolhas[i.id] ?? { quantidade: 0, destino: 'ESTOQUE' as const };
    const quantidade = Math.min(Math.max(0, e.quantidade), resta);
    const valor =
      quantidade > 0
        ? valorDaDevolucao(
            i,
            { quantidade: i.quantidadeDevolvida, valor: i.valorDevolvido },
            quantidade,
          )
        : 0;
    return { i, resta, quantidade, destino: e.destino, valor };
  });
  const escolhidas = linhas.filter((l) => l.quantidade > 0);
  const total = escolhidas.reduce((a, l) => a + l.valor, 0);
  const problema =
    escolhidas.length === 0
      ? 'Escolha o que o cliente está devolvendo.'
      : motivo.trim().length < 3
        ? 'Informe o motivo.'
        : restituicao === 'REEMBOLSO' && !forma
          ? 'Escolha como o dinheiro volta ao cliente.'
          : null;

  const operacao = useOperacaoAutorizada<DevolucaoDto>(
    (o) =>
      api<DevolucaoDto>('/devolucoes', {
        metodo: 'POST',
        corpo: {
          chaveIdempotencia: chave.current,
          vendaId: id,
          itens: escolhidas.map((l) => ({
            vendaItemId: l.i.id,
            quantidade: l.quantidade,
            destino: l.destino,
          })),
          motivo: motivo.trim(),
          restituicao,
          formaReembolsoId: restituicao === 'REEMBOLSO' ? forma : null,
          autorizacaoId: o.autorizacaoId,
        },
      }),
    (d) => {
      setFeita(d);
      for (const queryKey of CONSULTAS_ESTOQUE) void cliente.invalidateQueries({ queryKey });
    },
  );

  const alterar = (itemId: string, mudanca: Partial<Escolha>) =>
    setEscolhas((x) => ({
      ...x,
      [itemId]: { quantidade: 0, destino: 'ESTOQUE', ...x[itemId], ...mudanca },
    }));

  if (consulta.isPending) return <Loader />;
  if (consulta.isError) return <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>;
  if (!v) return null;

  type Linha = (typeof linhas)[number];
  const fechada = v.status !== 'FINALIZADA';
  const vendido = (l: Linha) =>
    l.resta === 0
      ? `vendido ${l.i.quantidade}, já devolvido`
      : l.i.quantidadeDevolvida > 0
        ? `vendido ${l.i.quantidade}, ${l.i.quantidadeDevolvida} já devolvida(s)`
        : `vendido ${l.i.quantidade}`;
  const campoQuantidade = (l: Linha) => (
    <NumberInput
      aria-label={`Devolver ${l.i.variacao.sku}`}
      min={0}
      max={l.resta}
      allowDecimal={false}
      allowNegative={false}
      value={l.quantidade}
      onChange={(n) => alterar(l.i.id, { quantidade: Number(n) || 0 })}
      disabled={fechada}
    />
  );
  const campoSituacao = (l: Linha) => (
    <Select
      aria-label={`Situação de ${l.i.variacao.sku}`}
      data={DESTINOS_DEVOLUCAO.map((d) => ({ value: d, label: ROTULOS_DESTINO_DEVOLUCAO[d] }))}
      value={l.destino}
      onChange={(d) => d && alterar(l.i.id, { destino: d as DestinoDevolucao })}
      allowDeselect={false}
      disabled={fechada}
    />
  );

  if (feita) return <DevolucaoFeita d={feita} />;

  return (
    <ExigeLoja>
      <Stack>
        <Group>
          <Anchor component={Link} to={`/vendas/${v.id}`} size="sm">
            ← Venda {v.numero}
          </Anchor>
          <Title order={2}>Devolver ou trocar</Title>
        </Group>
        <Text size="sm" c="dimmed">
          Venda {v.numero} de {dataHora(v.criadoEm)}, {formatarPreco(v.total)} ({v.formasPagamento}
          ). O cliente recebe de volta o que pagou pelos itens, já com os descontos.
        </Text>
        {v.status === 'CANCELADA' && (
          <Alert color="gray">Esta venda foi cancelada: não há o que devolver.</Alert>
        )}

        <Paper withBorder>
          {celular ? (
            <Stack gap={0}>
              {linhas.map((l) => (
                <Stack
                  key={l.i.id}
                  gap="xs"
                  p="sm"
                  style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
                >
                  <div>
                    <Text size="sm">{l.i.variacao.descricao}</Text>
                    <Text size="xs" c="dimmed">
                      <Text span ff="monospace" inherit>
                        {l.i.variacao.sku}
                      </Text>{' '}
                      · {vendido(l)}
                    </Text>
                  </div>
                  {l.resta > 0 && (
                    <Group gap="xs" wrap="nowrap" align="flex-start">
                      <div style={{ width: 90 }}>{campoQuantidade(l)}</div>
                      <div style={{ flex: 1 }}>{campoSituacao(l)}</div>
                    </Group>
                  )}
                  {l.valor > 0 && (
                    <Text size="sm" ta="right">
                      {formatarPreco(l.valor)}
                    </Text>
                  )}
                </Stack>
              ))}
            </Stack>
          ) : (
            <Table verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Item</Table.Th>
                  <Table.Th ta="right">Vendido</Table.Th>
                  <Table.Th w={120}>Devolver</Table.Th>
                  <Table.Th w={210}>Situação do item</Table.Th>
                  <Table.Th ta="right">Valor</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {linhas.map((l) => (
                  <Table.Tr key={l.i.id}>
                    <Table.Td>
                      <Text size="sm">{l.i.variacao.descricao}</Text>
                      <Text size="xs" c="dimmed" ff="monospace">
                        {l.i.variacao.sku}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right">
                      <Text size="sm">{l.i.quantidade}</Text>
                      {l.i.quantidadeDevolvida > 0 && (
                        <Text size="xs" c="dimmed">
                          {l.i.quantidadeDevolvida} já devolvida(s)
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      {l.resta === 0 ? (
                        <Text size="sm" c="dimmed">
                          Já devolvido
                        </Text>
                      ) : (
                        campoQuantidade(l)
                      )}
                    </Table.Td>
                    <Table.Td>{l.resta > 0 && campoSituacao(l)}</Table.Td>
                    <Table.Td ta="right">{l.valor > 0 ? formatarPreco(l.valor) : '—'}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
          <Group justify="space-between" p="md">
            <Button
              variant="subtle"
              size="xs"
              onClick={() =>
                setEscolhas(
                  Object.fromEntries(
                    linhas.map((l) => [l.i.id, { quantidade: l.resta, destino: l.destino }]),
                  ),
                )
              }
              disabled={v.status !== 'FINALIZADA'}
            >
              Devolver tudo
            </Button>
            <Text fw={700}>A devolver {formatarPreco(total)}</Text>
          </Group>
        </Paper>

        <Paper withBorder p="md">
          <Stack>
            <Autocomplete
              label="Motivo"
              placeholder="Ex.: não serviu no aparelho"
              data={MOTIVOS_COMUNS}
              value={motivo}
              onChange={setMotivo}
              maxLength={300}
            />
            <div>
              <Text size="sm" fw={500} mb={4}>
                Como o valor volta ao cliente
              </Text>
              <SegmentedControl
                value={restituicao}
                onChange={(r) => setRestituicao(r as Restituicao)}
                data={[
                  { value: 'VALE', label: ROTULOS_RESTITUICAO.VALE },
                  { value: 'REEMBOLSO', label: ROTULOS_RESTITUICAO.REEMBOLSO },
                ]}
              />
            </div>
            {restituicao === 'VALE' ? (
              <Text size="sm" c="dimmed">
                O vale tem o número da devolução e paga compras nesta loja: na troca, use-o no caixa
                agora; o que sobrar fica no vale para outra compra. O vale não dá troco em dinheiro.
              </Text>
            ) : (
              <>
                <Select
                  label="Devolver por"
                  placeholder="Escolha"
                  data={(parametros.data?.formasPagamento ?? []).map((f) => ({
                    value: f.id,
                    label: f.nome,
                  }))}
                  value={forma}
                  onChange={setForma}
                  w={260}
                />
                {!podeReembolsar && (
                  <Text size="sm" c="orange">
                    Devolver dinheiro precisa da autorização de um gerente.
                  </Text>
                )}
              </>
            )}
            <Group justify="flex-end">
              <Button
                leftSection={<IconArrowBackUp size={18} />}
                disabled={problema !== null || v.status !== 'FINALIZADA'}
                loading={operacao.enviando}
                onClick={() => void operacao.executar()}
              >
                Registrar devolução
              </Button>
            </Group>
            {problema && escolhidas.length > 0 && (
              <Text size="sm" c="dimmed" ta="right">
                {problema}
              </Text>
            )}
          </Stack>
        </Paper>
      </Stack>
      {operacao.modais}
    </ExigeLoja>
  );
}

/** Depois de gravar: o vale (com o atalho para a troca) ou o dinheiro a devolver. */
function DevolucaoFeita({ d }: { d: DevolucaoDto }) {
  const navegar = useNavigate();
  return (
    <Stack maw={560}>
      <Title order={2}>Devolução {d.numero} registrada</Title>
      <Paper withBorder p="md">
        <Stack>
          {d.valorVale > 0 && (
            <div>
              <Text size="sm" c="dimmed">
                Vale-troca nº {d.numero}
              </Text>
              <Text fz={28} fw={700} data-testid="valor-vale">
                {formatarPreco(d.valorVale)}
              </Text>
              <Text size="sm" c="dimmed">
                Anote o número para o cliente. Na troca, abra o caixa com o vale.
              </Text>
            </div>
          )}
          {d.valorReembolso > 0 && (
            <div>
              <Text size="sm" c="dimmed">
                Devolva ao cliente em {d.formaReembolso?.nome}
              </Text>
              <Text fz={28} fw={700}>
                {formatarPreco(d.valorReembolso)}
              </Text>
            </div>
          )}
          {d.valorTotal === 0 && <Text size="sm">Os itens não tinham valor a devolver.</Text>}
          <Group justify="flex-end">
            <Button variant="default" component={Link} to={`/devolucoes/${d.id}`}>
              Ver devolução
            </Button>
            {d.saldoVale > 0 && (
              <Button
                leftSection={<IconCash size={18} />}
                onClick={() => navegar(`/vendas/nova?vale=${d.numero}`)}
              >
                Trocar agora
              </Button>
            )}
          </Group>
        </Stack>
      </Paper>
    </Stack>
  );
}

/* ── Lista ─────────────────────────────────────────────────────────────── */

const POR_PAGINA = 30;

/** Dia de hoje e de 30 dias atrás no fuso do navegador ("2026-12-11"). */
function dia(deslocamento = 0): string {
  const d = new Date(Date.now() + deslocamento * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function Devolucoes() {
  const navegar = useNavigate();
  const [pagina, setPagina] = useState(1);
  const [de, setDe] = useState(dia(-30));
  const [ate, setAte] = useState(dia());
  const [status, setStatus] = useState<StatusDocumento | null>(null);
  const [numero, setNumero] = useState('');
  const [comSaldo, setComSaldo] = useState(false);
  const filtrar =
    <T,>(fn: (v: T) => void) =>
    (v: T) => {
      fn(v);
      setPagina(1);
    };
  const consulta = useQuery({
    queryKey: ['devolucoes', 'lista', pagina, de, ate, status, numero, comSaldo],
    queryFn: () =>
      api<ListaDevolucoesDto>('/devolucoes', {
        consulta: {
          pagina,
          porPagina: POR_PAGINA,
          de: numero || comSaldo ? undefined : de,
          ate: numero || comSaldo ? undefined : ate,
          status,
          numero: /^\d+$/.test(numero) ? numero : undefined,
          comSaldo: comSaldo || undefined,
        },
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <ExigeLoja>
      <Stack>
        <Title order={2}>Trocas e devoluções</Title>
        <Text size="sm" c="dimmed">
          Para devolver ou trocar, abra a venda (Vendas → a venda → Devolver ou trocar). Aqui ficam
          as devoluções feitas e os vales-troca.
        </Text>
        <Group align="flex-end" gap="sm">
          <TextInput
            type="date"
            label="De"
            value={de}
            onChange={(e) => filtrar(setDe)(e.currentTarget.value)}
            disabled={!!numero || comSaldo}
          />
          <TextInput
            type="date"
            label="Até"
            value={ate}
            onChange={(e) => filtrar(setAte)(e.currentTarget.value)}
            disabled={!!numero || comSaldo}
          />
          <Select
            label="Situação"
            placeholder="Todas"
            clearable
            w={150}
            data={STATUS_DOCUMENTO.map((s) => ({ value: s, label: ROTULOS_STATUS[s] }))}
            value={status}
            onChange={(v) => filtrar(setStatus)(v as StatusDocumento | null)}
          />
          <TextInput
            label="Nº (ou do vale)"
            w={130}
            value={numero}
            onChange={(e) => filtrar(setNumero)(e.currentTarget.value.replace(/\D/g, ''))}
          />
          <Checkbox
            label="Só vales com saldo"
            checked={comSaldo}
            onChange={(e) => filtrar(setComSaldo)(e.currentTarget.checked)}
            mb={8}
          />
        </Group>

        {consulta.isError ? (
          <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>
        ) : (
          <Paper withBorder>
            <Table.ScrollContainer minWidth={720}>
              <Table highlightOnHover verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Nº</Table.Th>
                    <Table.Th>Data</Table.Th>
                    <Table.Th>Venda</Table.Th>
                    <Table.Th ta="right">Itens</Table.Th>
                    <Table.Th ta="right">Valor</Table.Th>
                    <Table.Th>Restituição</Table.Th>
                    <Table.Th>Situação</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {consulta.data?.itens.map((d) => (
                    <Table.Tr
                      key={d.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => navegar(`/devolucoes/${d.id}`)}
                    >
                      <Table.Td>{d.numero}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{dataHora(d.criadoEm)}</Text>
                        <Text size="xs" c="dimmed">
                          {d.criadoPor.nome}
                        </Text>
                      </Table.Td>
                      <Table.Td>{d.venda.numero}</Table.Td>
                      <Table.Td ta="right">{d.quantidadeUnidades} un.</Table.Td>
                      <Table.Td ta="right">
                        <Text
                          size="sm"
                          fw={500}
                          td={d.status === 'CANCELADA' ? 'line-through' : undefined}
                        >
                          {formatarPreco(d.valorTotal)}
                        </Text>
                      </Table.Td>
                      <Table.Td>{textoRestituicao(d)}</Table.Td>
                      <Table.Td>
                        <SeloStatus status={d.status} />
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            {consulta.isPending && <Loader m="md" size="sm" />}
            {consulta.data?.total === 0 && (
              <Text c="dimmed" ta="center" py="xl">
                Nenhuma devolução encontrada.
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

/* ── Detalhe ───────────────────────────────────────────────────────────── */

export function DevolucaoDetalhe() {
  const { id } = useParams();
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const podeCancelar = usePode('vendas.cancelar');
  const [cancelando, setCancelando] = useState(false);
  const motivo = useRef('');
  const consulta = useQuery({
    queryKey: ['devolucoes', 'detalhe', id],
    queryFn: () => api<DevolucaoDto>(`/devolucoes/${id}`),
  });
  const cancelamento = useAutorizacaoNegativo(
    (autorizarNegativo) =>
      api<DevolucaoDto>(`/devolucoes/${id}/cancelar`, {
        metodo: 'POST',
        corpo: { motivo: motivo.current, autorizarNegativo },
      }),
    async (d) => {
      setCancelando(false);
      await Promise.all(
        CONSULTAS_ESTOQUE.map((queryKey) => cliente.invalidateQueries({ queryKey })),
      );
      avisarSucesso(`Devolução ${d.numero} cancelada.`);
    },
  );

  if (consulta.isPending) return <Loader />;
  if (consulta.isError) return <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>;
  const d = consulta.data;
  const usado = d.usosVale.some((u) => u.venda.status === 'FINALIZADA');

  return (
    <ExigeLoja>
      <Stack>
        <Group justify="space-between">
          <Group>
            <Anchor component={Link} to="/devolucoes" size="sm">
              ← Devoluções
            </Anchor>
            <Title order={2}>Devolução {d.numero}</Title>
            <SeloStatus status={d.status} />
          </Group>
          <Group>
            {d.saldoVale > 0 && (
              <Button
                leftSection={<IconCash size={16} />}
                onClick={() => navegar(`/vendas/nova?vale=${d.numero}`)}
              >
                Usar o vale no caixa
              </Button>
            )}
            {podeCancelar && d.status === 'CONFIRMADA' && !usado && (
              <Button variant="default" color="red" onClick={() => setCancelando(true)}>
                Cancelar devolução
              </Button>
            )}
          </Group>
        </Group>

        <Paper withBorder p="md">
          <SimpleGrid cols={{ base: 2, sm: 4 }}>
            <Campo rotulo="Data" valor={dataHora(d.criadoEm)} />
            <Campo rotulo="Feita por" valor={d.criadoPor.nome} />
            <div>
              <Text size="xs" c="dimmed">
                Venda
              </Text>
              <Anchor component={Link} to={`/vendas/${d.venda.id}`} size="sm">
                Venda {d.venda.numero}
              </Anchor>
            </div>
            <Campo rotulo="Valor devolvido" valor={formatarPreco(d.valorTotal)} />
            <Campo rotulo="Restituição" valor={textoRestituicao(d)} />
            {d.custoTotal !== null && (
              <Campo rotulo="Custo dos itens" valor={formatarPreco(d.custoTotal)} />
            )}
          </SimpleGrid>
          <Text size="sm" mt="md">
            Motivo: {d.motivo}
          </Text>
          {d.reembolsoAutorizadoPor && (
            <Text size="sm" c="dimmed" mt="xs">
              Devolução em dinheiro liberada por {d.reembolsoAutorizadoPor.nome}.
            </Text>
          )}
        </Paper>

        {d.cancelamento && (
          <Alert color="gray" title="Devolução cancelada">
            {dataHora(d.cancelamento.em)} por {d.cancelamento.por.nome}: {d.cancelamento.motivo}
          </Alert>
        )}

        {d.valorVale > 0 && (
          <Paper withBorder p="md">
            <Group justify="space-between" mb="xs">
              <Text fw={500}>Vale-troca nº {d.numero}</Text>
              <Text size="sm">
                {formatarPreco(d.valorVale)} · saldo{' '}
                <Text span fw={700} data-testid="saldo-vale">
                  {formatarPreco(d.saldoVale)}
                </Text>
              </Text>
            </Group>
            {d.usosVale.length === 0 ? (
              <Text size="sm" c="dimmed">
                Ainda não foi usado.
              </Text>
            ) : (
              <Stack gap={4}>
                {d.usosVale.map((u) => (
                  <Group key={u.venda.id} justify="space-between">
                    <Anchor component={Link} to={`/vendas/${u.venda.id}`} size="sm">
                      Venda {u.venda.numero}
                      {u.venda.status === 'CANCELADA' && ' (cancelada: o valor voltou ao vale)'}
                    </Anchor>
                    <Text size="sm">{formatarPreco(u.valor)}</Text>
                  </Group>
                ))}
              </Stack>
            )}
          </Paper>
        )}

        <Paper withBorder>
          <Table.ScrollContainer minWidth={600}>
            <Table verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Item</Table.Th>
                  <Table.Th ta="right">Qtd.</Table.Th>
                  <Table.Th>Situação</Table.Th>
                  <Table.Th ta="right">Valor</Table.Th>
                  {d.custoTotal !== null && <Table.Th ta="right">Custo</Table.Th>}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {d.itens.map((i) => (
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
                    <Table.Td>{ROTULOS_DESTINO_DEVOLUCAO[i.destino]}</Table.Td>
                    <Table.Td ta="right">{formatarPreco(i.valor)}</Table.Td>
                    {i.custoUnitario !== null && (
                      <Table.Td ta="right">
                        {formatarPreco(Math.round(i.custoUnitario * i.quantidade))}
                      </Table.Td>
                    )}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Paper>
      </Stack>
      <ModalCancelar
        aberto={cancelando}
        titulo={`Cancelar a devolução ${d.numero}`}
        aviso="Os itens que voltaram ao estoque saem de novo e o vale deixa de valer. Use quando a devolução foi registrada por engano."
        rotuloBotao="Cancelar devolução"
        exemplo="Ex.: registrada na venda errada"
        aoFechar={() => setCancelando(false)}
        enviando={cancelamento.enviando}
        aoConfirmar={(m) => {
          motivo.current = m;
          void cancelamento.executar();
        }}
      />
      {cancelamento.modal}
    </ExigeLoja>
  );
}
