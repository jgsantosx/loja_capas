import {
  formatarPreco,
  type ListaVendasDto,
  STATUS_VENDA,
  type StatusVenda,
  type VendaDto,
} from '@loja/shared';
import {
  Alert,
  Anchor,
  Button,
  Checkbox,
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
} from '@mantine/core';
import { IconArrowBackUp, IconCash } from '@tabler/icons-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, mensagemDeErro } from '../../api/cliente';
import { CONSULTAS_ESTOQUE, dataHora } from '../../api/estoque';
import { useParametrosVenda } from '../../api/vendas';
import { useOperacaoAutorizada } from '../../componentes/autorizacao';
import { avisarSucesso } from '../../componentes/avisos';
import { ModalCancelar, SeloStatus } from '../../componentes/documentos';
import { ExigeLoja } from '../../componentes/ExigeLoja';
import { Paginacao } from '../../componentes/Paginacao';
import { useSessaoAtiva } from '../../sessao/sessao';
import { Campo } from '../estoque/Entradas';

const POR_PAGINA = 30;
const ROTULOS_STATUS: Record<StatusVenda, string> = {
  FINALIZADA: 'Finalizadas',
  CANCELADA: 'Canceladas',
};

/** Hoje no fuso do navegador, no formato do campo de data ("2026-12-11"). */
function hoje(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function Vendas() {
  const navegar = useNavigate();
  const sessao = useSessaoAtiva();
  const formas = useParametrosVenda();
  const [pagina, setPagina] = useState(1);
  const [de, setDe] = useState(hoje());
  const [ate, setAte] = useState(hoje());
  const [status, setStatus] = useState<StatusVenda | null>(null);
  const [forma, setForma] = useState<string | null>(null);
  const [minhas, setMinhas] = useState(false);
  const [numero, setNumero] = useState('');
  const filtrar =
    <T,>(fn: (v: T) => void) =>
    (v: T) => {
      fn(v);
      setPagina(1);
    };

  const consulta = useQuery({
    queryKey: ['vendas', 'lista', pagina, de, ate, status, forma, minhas, numero],
    queryFn: () =>
      api<ListaVendasDto>('/vendas', {
        consulta: {
          pagina,
          porPagina: POR_PAGINA,
          // Pelo número, procura em qualquer data.
          de: numero ? undefined : de,
          ate: numero ? undefined : ate,
          status,
          formaPagamentoId: forma,
          vendedorId: minhas ? sessao.usuario.id : undefined,
          numero: /^\d+$/.test(numero) ? numero : undefined,
        },
      }),
    placeholderData: keepPreviousData,
  });
  const resumo = consulta.data?.resumo;

  return (
    <ExigeLoja>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Vendas</Title>
          <Button component={Link} to="/vendas/nova" leftSection={<IconCash size={16} />}>
            Vender
          </Button>
        </Group>
        <Group align="flex-end" gap="sm">
          <TextInput
            type="date"
            label="De"
            value={de}
            onChange={(e) => filtrar(setDe)(e.currentTarget.value)}
            disabled={!!numero}
          />
          <TextInput
            type="date"
            label="Até"
            value={ate}
            onChange={(e) => filtrar(setAte)(e.currentTarget.value)}
            disabled={!!numero}
          />
          <Select
            label="Situação"
            placeholder="Todas"
            clearable
            w={150}
            data={STATUS_VENDA.map((s) => ({ value: s, label: ROTULOS_STATUS[s] }))}
            value={status}
            onChange={(v) => filtrar(setStatus)(v as StatusVenda | null)}
          />
          <Select
            label="Pagamento"
            placeholder="Todos"
            clearable
            w={190}
            data={(formas.data?.formasPagamento ?? []).map((f) => ({ value: f.id, label: f.nome }))}
            value={forma}
            onChange={filtrar(setForma)}
          />
          <TextInput
            label="Nº da venda"
            w={110}
            value={numero}
            onChange={(e) => filtrar(setNumero)(e.currentTarget.value.replace(/\D/g, ''))}
          />
          <Checkbox
            label="Só as minhas"
            checked={minhas}
            onChange={(e) => filtrar(setMinhas)(e.currentTarget.checked)}
            mb={8}
          />
        </Group>

        {resumo && (
          <Paper withBorder p="md">
            <SimpleGrid cols={{ base: 2, sm: 4 }}>
              <Campo rotulo="Vendas finalizadas" valor={String(resumo.quantidade)} />
              <Campo rotulo="Total vendido" valor={formatarPreco(resumo.total)} />
              <Campo
                rotulo="Ticket médio"
                valor={
                  resumo.quantidade
                    ? formatarPreco(Math.round(resumo.total / resumo.quantidade))
                    : '—'
                }
              />
              <Campo rotulo="Descontos dados" valor={formatarPreco(resumo.descontoTotal)} />
            </SimpleGrid>
            {resumo.porForma.length > 0 && (
              <>
                <Text size="xs" fw={700} c="dimmed" tt="uppercase" mt="md" mb={4}>
                  Por forma de pagamento
                </Text>
                <Group gap="xl">
                  {resumo.porForma.map((f) => (
                    <div key={f.formaPagamento.id}>
                      <Text size="sm" c="dimmed">
                        {f.formaPagamento.nome}
                      </Text>
                      <Text fw={500}>{formatarPreco(f.total)}</Text>
                    </div>
                  ))}
                  {resumo.valesUsados > 0 && (
                    <div>
                      <Text size="sm" c="dimmed">
                        Vale-troca
                      </Text>
                      <Text fw={500}>{formatarPreco(resumo.valesUsados)}</Text>
                    </div>
                  )}
                  {resumo.troco > 0 && (
                    <div>
                      <Text size="sm" c="dimmed">
                        Troco devolvido
                      </Text>
                      <Text fw={500}>{formatarPreco(resumo.troco)}</Text>
                    </div>
                  )}
                </Group>
              </>
            )}
            {resumo.devolucoes && resumo.devolucoes.quantidade > 0 && (
              <>
                <Text size="xs" fw={700} c="dimmed" tt="uppercase" mt="md" mb={4}>
                  Devoluções no período
                </Text>
                <Group gap="xl">
                  <div>
                    <Text size="sm" c="dimmed">
                      {resumo.devolucoes.quantidade === 1
                        ? '1 devolução'
                        : `${resumo.devolucoes.quantidade} devoluções`}
                    </Text>
                    <Text fw={500}>− {formatarPreco(resumo.devolucoes.valor)}</Text>
                  </div>
                  {resumo.devolucoes.valorVale > 0 && (
                    <div>
                      <Text size="sm" c="dimmed">
                        Em vale-troca
                      </Text>
                      <Text fw={500}>{formatarPreco(resumo.devolucoes.valorVale)}</Text>
                    </div>
                  )}
                  {resumo.devolucoes.reembolsosPorForma.map((f) => (
                    <div key={f.formaPagamento.id}>
                      <Text size="sm" c="dimmed">
                        Devolvido em {f.formaPagamento.nome}
                      </Text>
                      <Text fw={500}>− {formatarPreco(f.total)}</Text>
                    </div>
                  ))}
                </Group>
              </>
            )}
          </Paper>
        )}

        {consulta.isError ? (
          <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>
        ) : (
          <Paper withBorder>
            <Table.ScrollContainer minWidth={680}>
              <Table highlightOnHover verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Nº</Table.Th>
                    <Table.Th>Data</Table.Th>
                    <Table.Th ta="right">Itens</Table.Th>
                    <Table.Th>Pagamento</Table.Th>
                    <Table.Th ta="right">Total</Table.Th>
                    <Table.Th>Situação</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {consulta.data?.itens.map((v) => (
                    <Table.Tr
                      key={v.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => navegar(`/vendas/${v.id}`)}
                    >
                      <Table.Td>{v.numero}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{dataHora(v.criadoEm)}</Text>
                        <Text size="xs" c="dimmed">
                          {v.vendedor.nome}
                        </Text>
                      </Table.Td>
                      <Table.Td ta="right">{v.quantidadeUnidades} un.</Table.Td>
                      <Table.Td>{v.formasPagamento}</Table.Td>
                      <Table.Td ta="right">
                        <Text
                          size="sm"
                          fw={500}
                          td={v.status === 'CANCELADA' ? 'line-through' : undefined}
                        >
                          {formatarPreco(v.total)}
                        </Text>
                        {v.descontoTotal > 0 && (
                          <Text size="xs" c="dimmed">
                            desconto {formatarPreco(v.descontoTotal)}
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <SeloStatus status={v.status} />
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            {consulta.isPending && <Loader m="md" size="sm" />}
            {consulta.data?.total === 0 && (
              <Text c="dimmed" ta="center" py="xl">
                Nenhuma venda no período.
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

export function VendaDetalhe() {
  const { id } = useParams();
  const cliente = useQueryClient();
  const [cancelando, setCancelando] = useState(false);
  const motivo = useRef('');
  const consulta = useQuery({
    queryKey: ['vendas', 'detalhe', id],
    queryFn: () => api<VendaDto>(`/vendas/${id}`),
  });
  const cancelar = useOperacaoAutorizada<VendaDto>(
    (o) =>
      api<VendaDto>(`/vendas/${id}/cancelar`, {
        metodo: 'POST',
        corpo: { motivo: motivo.current, autorizacaoId: o.autorizacaoId },
      }),
    (venda) => {
      setCancelando(false);
      cliente.setQueryData(['vendas', 'detalhe', id], venda);
      for (const queryKey of CONSULTAS_ESTOQUE) void cliente.invalidateQueries({ queryKey });
      avisarSucesso(`Venda ${venda.numero} cancelada. Os itens voltaram ao estoque.`);
    },
  );

  if (consulta.isPending) return <Loader />;
  if (consulta.isError) return <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>;
  const v = consulta.data;
  const lucro = v.custoTotal === null ? null : v.total - v.custoTotal;
  const comDevolucao = v.devolucoes.some((d) => d.status === 'CONFIRMADA');
  const algoADevolver = v.itens.some((i) => i.quantidadeDevolvida < i.quantidade);
  const devolvido = v.itens.some((i) => i.quantidadeDevolvida > 0);

  return (
    <ExigeLoja>
      <Stack>
        <Group justify="space-between">
          <Group>
            <Anchor component={Link} to="/vendas" size="sm">
              ← Vendas
            </Anchor>
            <Title order={2}>Venda {v.numero}</Title>
            <SeloStatus status={v.status} />
          </Group>
          <Group>
            {v.status === 'FINALIZADA' && algoADevolver && (
              <Button
                component={Link}
                to={`/vendas/${v.id}/devolver`}
                variant="light"
                leftSection={<IconArrowBackUp size={16} />}
              >
                Devolver ou trocar
              </Button>
            )}
            {v.status === 'FINALIZADA' && !comDevolucao && (
              <Button variant="default" color="red" onClick={() => setCancelando(true)}>
                Cancelar venda
              </Button>
            )}
          </Group>
        </Group>

        <Paper withBorder p="md">
          <SimpleGrid cols={{ base: 2, sm: 4 }}>
            <Campo rotulo="Data" valor={dataHora(v.criadoEm)} />
            <Campo rotulo="Vendedor" valor={v.vendedor.nome} />
            <Campo rotulo="Total" valor={formatarPreco(v.total)} />
            <Campo rotulo="Pagamento" valor={v.formasPagamento} />
            {v.descontoTotal > 0 && (
              <Campo
                rotulo="Desconto"
                valor={`${formatarPreco(v.descontoTotal)} (${((v.descontoTotal * 100) / v.subtotal).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%)`}
              />
            )}
            {v.troco > 0 && <Campo rotulo="Troco" valor={formatarPreco(v.troco)} />}
            {lucro !== null && (
              <Campo
                rotulo="Lucro bruto"
                valor={`${formatarPreco(lucro)}${v.total > 0 ? ` (${((lucro * 100) / v.total).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%)` : ''}`}
              />
            )}
          </SimpleGrid>
          {v.observacao && (
            <Text size="sm" mt="md">
              {v.observacao}
            </Text>
          )}
          {(v.descontoAutorizadoPor || v.negativoAutorizadoPor) && (
            <Text size="sm" c="dimmed" mt="md">
              {v.descontoAutorizadoPor && `Desconto liberado por ${v.descontoAutorizadoPor.nome}. `}
              {v.negativoAutorizadoPor &&
                `Saldo negativo liberado por ${v.negativoAutorizadoPor.nome}.`}
            </Text>
          )}
        </Paper>

        {v.cancelamento && (
          <Alert color="gray" title="Venda cancelada">
            {dataHora(v.cancelamento.em)} por {v.cancelamento.por.nome}
            {v.cancelamento.autorizadoPor &&
              `, autorizado por ${v.cancelamento.autorizadoPor.nome}`}
            : {v.cancelamento.motivo}
          </Alert>
        )}

        {v.devolucoes.length > 0 && (
          <Paper withBorder p="md">
            <Text fw={500} mb="xs">
              Devoluções
            </Text>
            <Stack gap={4}>
              {v.devolucoes.map((d) => (
                <Group key={d.id} justify="space-between">
                  <Group gap="xs">
                    <Anchor component={Link} to={`/devolucoes/${d.id}`} size="sm">
                      Devolução {d.numero}
                    </Anchor>
                    <Text size="sm" c="dimmed">
                      {dataHora(d.criadoEm)}
                    </Text>
                    {d.status === 'CANCELADA' && <SeloStatus status={d.status} />}
                  </Group>
                  <Text size="sm" td={d.status === 'CANCELADA' ? 'line-through' : undefined}>
                    {formatarPreco(d.valorTotal)}
                  </Text>
                </Group>
              ))}
            </Stack>
            {comDevolucao && v.status === 'FINALIZADA' && (
              <Text size="xs" c="dimmed" mt="xs">
                Venda com devolução não é cancelada: devolva os itens que faltam, ou cancele a
                devolução antes.
              </Text>
            )}
          </Paper>
        )}

        <Paper withBorder>
          <Table.ScrollContainer minWidth={640}>
            <Table verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Item</Table.Th>
                  <Table.Th ta="right">Qtd.</Table.Th>
                  <Table.Th ta="right">Preço</Table.Th>
                  <Table.Th ta="right">Desconto</Table.Th>
                  <Table.Th ta="right">Total</Table.Th>
                  {devolvido && <Table.Th ta="right">Devolvido</Table.Th>}
                  {v.custoTotal !== null && <Table.Th ta="right">Custo</Table.Th>}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {v.itens.map((i) => (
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
                    <Table.Td ta="right">{formatarPreco(i.precoUnitario)}</Table.Td>
                    <Table.Td ta="right">
                      {i.descontoItem + i.descontoRateado > 0
                        ? formatarPreco(i.descontoItem + i.descontoRateado)
                        : '—'}
                    </Table.Td>
                    <Table.Td ta="right">{formatarPreco(i.total)}</Table.Td>
                    {devolvido && (
                      <Table.Td ta="right">
                        {i.quantidadeDevolvida > 0
                          ? `${i.quantidadeDevolvida} (${formatarPreco(i.valorDevolvido)})`
                          : '—'}
                      </Table.Td>
                    )}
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
          <Stack gap={4} p="md" align="flex-end">
            <Text size="sm">Subtotal {formatarPreco(v.subtotal)}</Text>
            {v.descontoItens > 0 && (
              <Text size="sm">Descontos nos itens − {formatarPreco(v.descontoItens)}</Text>
            )}
            {v.descontoGeral > 0 && (
              <Text size="sm">Desconto na venda − {formatarPreco(v.descontoGeral)}</Text>
            )}
            <Text fw={700}>Total {formatarPreco(v.total)}</Text>
          </Stack>
        </Paper>

        <Paper withBorder p="md">
          <Text fw={500} mb="xs">
            Pagamentos
          </Text>
          <Stack gap={4}>
            {v.pagamentos.map((p) => (
              <Group key={p.id} justify="space-between">
                <Text size="sm">
                  {p.formaPagamento.nome}
                  {p.parcelas > 1 && ` em ${p.parcelas}x`}
                  {p.valorRecebido !== null &&
                    ` · recebido ${formatarPreco(p.valorRecebido)}, troco ${formatarPreco(p.troco)}`}
                </Text>
                <Text size="sm">{formatarPreco(p.valor)}</Text>
              </Group>
            ))}
            {v.vales.map((x) => (
              <Group key={x.devolucaoId} justify="space-between">
                <Anchor component={Link} to={`/devolucoes/${x.devolucaoId}`} size="sm">
                  Vale-troca nº {x.numero}
                </Anchor>
                <Text size="sm">{formatarPreco(x.valor)}</Text>
              </Group>
            ))}
            {v.pagamentos.length === 0 && v.vales.length === 0 && (
              <Text size="sm" c="dimmed">
                Sem pagamento (venda de valor zero).
              </Text>
            )}
          </Stack>
        </Paper>
      </Stack>

      <ModalCancelar
        aberto={cancelando}
        titulo={`Cancelar a venda ${v.numero}`}
        aviso="Os itens voltam ao estoque. A devolução do dinheiro ao cliente é feita fora do sistema."
        rotuloBotao="Cancelar venda"
        exemplo="Ex.: cliente desistiu; cobrado errado"
        aoFechar={() => setCancelando(false)}
        enviando={cancelar.enviando}
        aoConfirmar={(m) => {
          motivo.current = m;
          void cancelar.executar();
        }}
      />
      {cancelar.modais}
    </ExigeLoja>
  );
}
