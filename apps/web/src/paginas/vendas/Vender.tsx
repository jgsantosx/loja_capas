import {
  calcularVenda,
  descontoAcimaDoLimite,
  type FormaPagamentoDto,
  formatarPreco,
  lerPreco,
  PARCELAS_MAXIMAS,
  percentualDesconto,
  PRECO_MAXIMO,
  problemaNosPagamentos,
  QUANTIDADE_MAXIMA_VENDA,
  somaVales,
  trocoDosPagamentos,
  type ValeTrocaDto,
  type VendaDto,
} from '@loja/shared';
import {
  ActionIcon,
  Alert,
  Button,
  Divider,
  Grid,
  Group,
  Loader,
  Modal,
  NumberInput,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconAlertTriangle, IconCash, IconTrash, IconX } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, ErroApi } from '../../api/cliente';
import { CONSULTAS_ESTOQUE, type ItemEscolhido } from '../../api/estoque';
import {
  type Carrinho,
  carrinhoVazio,
  lerDesconto,
  type LinhaPagamento,
  type LinhaVale,
  valesAplicados,
  useCarrinho,
  useParametrosVenda,
} from '../../api/vendas';
import { useOperacaoAutorizada } from '../../componentes/autorizacao';
import { avisarErro } from '../../componentes/avisos';
import { ExigeLoja } from '../../componentes/ExigeLoja';
import { SeletorItem } from '../../componentes/SeletorItem';
import { useSessaoAtiva } from '../../sessao/sessao';

/** Caixa: monta a venda (leitor de código de barras), descontos, pagamentos e finaliza. */
export function Vender() {
  const sessao = useSessaoAtiva();
  return (
    <ExigeLoja>
      {sessao.lojaAtiva && (
        // Trocar de loja troca o carrinho (cada loja tem o seu).
        <Caixa
          key={sessao.lojaAtiva.id}
          usuarioId={sessao.usuario.id}
          lojaId={sessao.lojaAtiva.id}
        />
      )}
    </ExigeLoja>
  );
}

function adicionar(c: Carrinho, item: ItemEscolhido): Carrinho {
  const existente = c.itens.find((l) => l.item.id === item.id);
  return {
    ...c,
    itens: existente
      ? c.itens.map((l) =>
          l === existente ? { ...l, quantidade: (Number(l.quantidade) || 0) + 1 } : l,
        )
      : [...c.itens, { item, quantidade: 1, desconto: '' }],
  };
}

function Caixa({ usuarioId, lojaId }: { usuarioId: string; lojaId: string }) {
  const cliente = useQueryClient();
  const parametros = useParametrosVenda();
  const [c, setC] = useCarrinho(usuarioId, lojaId);
  const [concluida, setConcluida] = useState<VendaDto | null>(null);
  const [limpar, setLimpar] = useState(false);

  const formas = parametros.data?.formasPagamento ?? [];
  const formaPorId = new Map(formas.map((f) => [f.id, f]));

  // Cálculo igual ao da API (regras puras do pacote compartilhado).
  const linhas = c.itens.map((l) => {
    const q = Number(l.quantidade);
    const qOk = Number.isInteger(q) && q >= 1 && q <= QUANTIDADE_MAXIMA_VENDA;
    const bruto = (qOk ? q : 0) * l.item.precoVenda;
    const desconto = lerDesconto(l.desconto, bruto);
    return {
      l,
      q: qOk ? q : 0,
      qOk,
      bruto,
      desconto,
      descontoOk: desconto !== null && desconto <= bruto,
    };
  });
  const paraCalculo = linhas.map((x) => ({
    quantidade: x.q,
    precoUnitario: x.l.item.precoVenda,
    descontoItem: x.descontoOk ? x.desconto! : 0,
  }));
  const base = paraCalculo.reduce((a, i) => a + i.quantidade * i.precoUnitario - i.descontoItem, 0);
  const descontoGeral = lerDesconto(c.descontoGeral, base);
  const descontoGeralOk = descontoGeral !== null && descontoGeral <= base;
  const calculo = calcularVenda(paraCalculo, descontoGeralOk ? descontoGeral : 0);
  const pagamentos = c.pagamentos.map((p) => ({
    ...p,
    tipo: formaPorId.get(p.formaPagamentoId)?.tipo ?? ('OUTROS' as const),
  }));
  const vales = valesAplicados(c.vales ?? [], calculo.total);
  const totalVales = somaVales(vales);
  const pago = pagamentos.reduce((a, p) => a + p.valor, 0);
  const falta = calculo.total - totalVales - pago;
  const troco = trocoDosPagamentos(pagamentos);
  const limite = parametros.data?.descontoMaximoPct ?? null;
  const acimaDoLimite =
    limite !== null && calculo.descontoTotal > 0 && descontoAcimaDoLimite(calculo, limite);

  const problemaItens =
    c.itens.length === 0
      ? 'Leia o código de barras ou busque o produto.'
      : linhas.some((x) => !x.qOk)
        ? 'Confira as quantidades.'
        : linhas.some((x) => !x.descontoOk)
          ? 'Desconto inválido em um item (máximo: o valor do item).'
          : !descontoGeralOk
            ? 'Desconto da venda inválido (máximo: o valor da venda).'
            : calculo.subtotal > PRECO_MAXIMO
              ? 'A venda passa do valor máximo.'
              : null;
  const problema = problemaItens ?? problemaNosPagamentos(calculo.total - totalVales, pagamentos);

  // Vindo de uma devolução ("Trocar agora"), o caixa abre com o vale lançado.
  const [busca, setBusca] = useSearchParams();
  const valeDaUrl = busca.get('vale');
  const lendoVale = useRef(false);
  useEffect(() => {
    if (!valeDaUrl || lendoVale.current) return;
    lendoVale.current = true;
    api<ValeTrocaDto>('/devolucoes/vale', { consulta: { numero: valeDaUrl } })
      .then((v) =>
        setC((x) =>
          (x.vales ?? []).some((l) => l.devolucaoId === v.devolucaoId) || v.saldo <= 0
            ? x
            : {
                ...x,
                vales: [
                  ...(x.vales ?? []),
                  { devolucaoId: v.devolucaoId, numero: v.numero, saldo: v.saldo },
                ],
              },
        ),
      )
      .catch(avisarErro)
      .finally(() => {
        lendoVale.current = false;
        setBusca({}, { replace: true });
      });
  }, [valeDaUrl, setC, setBusca]);

  const operacao = useOperacaoAutorizada<VendaDto>(
    async (o) => {
      try {
        return await api<VendaDto>('/vendas', {
          metodo: 'POST',
          corpo: {
            chaveIdempotencia: c.chave,
            itens: c.itens.map((l, k) => ({
              variacaoId: l.item.id,
              quantidade: linhas[k]!.q,
              precoUnitario: l.item.precoVenda,
              descontoItem: paraCalculo[k]!.descontoItem,
            })),
            descontoGeral: calculo.descontoGeral,
            pagamentos: c.pagamentos.map((p) => ({
              formaPagamentoId: p.formaPagamentoId,
              valor: p.valor,
              parcelas: p.parcelas,
              valorRecebido: p.valorRecebido,
            })),
            vales: vales
              .filter((v) => v.valor > 0)
              .map((v) => ({ devolucaoId: v.devolucaoId, valor: v.valor })),
            observacao: c.observacao,
            autorizarNegativo: o.autorizarNegativo,
            autorizacaoId: o.autorizacaoId,
          },
        });
      } catch (e) {
        // Recusa definitiva: nada foi gravado, e a venda pode mudar antes da próxima tentativa.
        // Sem resposta (conexão), a chave fica: se a venda chegou a ser gravada, volta a mesma.
        if (e instanceof ErroApi && e.status >= 400 && e.status < 500) {
          setC((x) => ({ ...x, chave: crypto.randomUUID() }));
        }
        throw e;
      }
    },
    (venda) => {
      setConcluida(venda);
      setC(carrinhoVazio());
      for (const queryKey of CONSULTAS_ESTOQUE) void cliente.invalidateQueries({ queryKey });
    },
    (e) => {
      if (!(e instanceof ErroApi) || e.codigo !== 'PRECO_ALTERADO') return false;
      const novos = new Map(
        ((e.detalhes as { itens?: { variacaoId: string; precoAtual: number }[] })?.itens ?? []).map(
          (i) => [i.variacaoId, i.precoAtual],
        ),
      );
      setC((x) => ({
        ...x,
        itens: x.itens.map((l) =>
          novos.has(l.item.id)
            ? { ...l, item: { ...l.item, precoVenda: novos.get(l.item.id)! } }
            : l,
        ),
      }));
      notifications.show({
        color: 'orange',
        title: 'Preço atualizado',
        message: `${e.message} Os pagamentos podem precisar de ajuste.`,
        autoClose: 10_000,
      });
      return true;
    },
  );

  const alterarItem = (k: number, mudanca: Partial<Carrinho['itens'][number]>) =>
    setC((x) => ({ ...x, itens: x.itens.map((l, j) => (j === k ? { ...l, ...mudanca } : l)) }));

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Vender</Title>
        {c.itens.length > 0 && (
          <Button variant="subtle" color="red" size="xs" onClick={() => setLimpar(true)}>
            Desistir desta venda
          </Button>
        )}
      </Group>
      <Grid gap="md">
        <Grid.Col span={{ base: 12, md: 7, lg: 8 }}>
          <Paper withBorder p="md">
            <Stack>
              <SeletorItem aoEscolher={(item) => setC((x) => adicionar(x, item))} autoFocus />
              {c.itens.length === 0 ? (
                <Text c="dimmed" ta="center" py="xl" size="sm">
                  Nenhum item. Leia o código de barras ou busque o produto acima.
                </Text>
              ) : (
                <Table.ScrollContainer minWidth={620}>
                  <Table verticalSpacing="xs">
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>Item</Table.Th>
                        <Table.Th w={100}>Qtd.</Table.Th>
                        <Table.Th ta="right">Preço</Table.Th>
                        <Table.Th w={110}>Desconto</Table.Th>
                        <Table.Th ta="right">Total</Table.Th>
                        <Table.Th w={36} />
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {linhas.map((x, k) => {
                        const fica = x.l.item.saldo - x.q;
                        return (
                          <Table.Tr key={x.l.item.id}>
                            <Table.Td>
                              <Text size="sm">{x.l.item.descricao}</Text>
                              <Text size="xs" c="dimmed">
                                <Text span ff="monospace" size="xs">
                                  {x.l.item.sku}
                                </Text>
                                {' · '}
                                {fica < 0 ? (
                                  <Text span c="orange" size="xs">
                                    {x.l.item.saldo} em estoque
                                  </Text>
                                ) : (
                                  `${x.l.item.saldo} em estoque`
                                )}
                              </Text>
                            </Table.Td>
                            <Table.Td>
                              <NumberInput
                                aria-label={`Quantidade de ${x.l.item.sku}`}
                                size="xs"
                                min={1}
                                max={QUANTIDADE_MAXIMA_VENDA}
                                allowDecimal={false}
                                allowNegative={false}
                                value={x.l.quantidade}
                                onChange={(v) => alterarItem(k, { quantidade: v })}
                                error={!x.qOk}
                              />
                            </Table.Td>
                            <Table.Td ta="right">
                              <Text size="sm">{formatarPreco(x.l.item.precoVenda)}</Text>
                            </Table.Td>
                            <Table.Td>
                              <TextInput
                                aria-label={`Desconto de ${x.l.item.sku}`}
                                size="xs"
                                placeholder="0,00 ou %"
                                value={x.l.desconto}
                                onChange={(e) =>
                                  alterarItem(k, { desconto: e.currentTarget.value })
                                }
                                error={!x.descontoOk}
                              />
                            </Table.Td>
                            <Table.Td ta="right">
                              <Text size="sm" fw={500}>
                                {formatarPreco(x.bruto - (x.descontoOk ? x.desconto! : 0))}
                              </Text>
                              {x.descontoOk && x.desconto! > 0 && (
                                <Text size="xs" c="dimmed" td="line-through">
                                  {formatarPreco(x.bruto)}
                                </Text>
                              )}
                            </Table.Td>
                            <Table.Td>
                              <ActionIcon
                                variant="subtle"
                                color="red"
                                aria-label={`Remover ${x.l.item.sku}`}
                                onClick={() =>
                                  setC((y) => ({ ...y, itens: y.itens.filter((_, j) => j !== k) }))
                                }
                              >
                                <IconTrash size={16} />
                              </ActionIcon>
                            </Table.Td>
                          </Table.Tr>
                        );
                      })}
                    </Table.Tbody>
                  </Table>
                </Table.ScrollContainer>
              )}
            </Stack>
          </Paper>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 5, lg: 4 }}>
          <Paper withBorder p="md">
            <Stack gap="sm">
              <Linha rotulo="Subtotal" valor={formatarPreco(calculo.subtotal)} />
              {calculo.descontoItens > 0 && (
                <Linha
                  rotulo="Descontos nos itens"
                  valor={`− ${formatarPreco(calculo.descontoItens)}`}
                />
              )}
              <TextInput
                label="Desconto na venda"
                placeholder="0,00 ou 10%"
                value={c.descontoGeral}
                onChange={(e) => {
                  const descontoGeral = e.currentTarget.value;
                  setC((x) => ({ ...x, descontoGeral }));
                }}
                error={!descontoGeralOk && 'Desconto inválido'}
              />
              <Divider />
              <Group justify="space-between" align="baseline">
                <Text fw={700}>Total</Text>
                <Text fw={700} fz={28} data-testid="total-venda">
                  {formatarPreco(calculo.total)}
                </Text>
              </Group>
              {calculo.descontoTotal > 0 && (
                <Text size="xs" c="dimmed" ta="right">
                  desconto de {percentualDesconto(calculo).toLocaleString('pt-BR')}%
                </Text>
              )}
              {acimaDoLimite && (
                <Alert color="orange" p="xs" icon={<IconAlertTriangle size={16} />}>
                  O desconto passa do seu limite de {limite!.toLocaleString('pt-BR')}%: ao
                  finalizar, um gerente vai precisar autorizar.
                </Alert>
              )}

              <Divider label="Pagamento" labelPosition="left" />
              <Pagamentos
                formas={formas}
                carregando={parametros.isPending}
                linhas={c.pagamentos}
                vales={vales}
                falta={falta}
                aoMudar={(p) => setC((x) => ({ ...x, pagamentos: p }))}
                aoMudarVales={(v) =>
                  setC((x) => ({
                    ...x,
                    vales: v.map(({ devolucaoId, numero, saldo }) => ({
                      devolucaoId,
                      numero,
                      saldo,
                    })),
                  }))
                }
              />
              {troco > 0 && (
                <Group justify="space-between">
                  <Text fw={700} c="blue">
                    Troco
                  </Text>
                  <Text fw={700} fz="xl" c="blue" data-testid="troco">
                    {formatarPreco(troco)}
                  </Text>
                </Group>
              )}
              <TextInput
                label="Observação"
                placeholder="Opcional"
                maxLength={300}
                value={c.observacao}
                onChange={(e) => {
                  const observacao = e.currentTarget.value;
                  setC((x) => ({ ...x, observacao }));
                }}
              />
              <Button
                size="lg"
                color="green"
                leftSection={<IconCash size={20} />}
                disabled={problema !== null}
                loading={operacao.enviando}
                onClick={() => void operacao.executar()}
              >
                Finalizar venda
              </Button>
              {problema && c.itens.length > 0 && (
                <Text size="sm" c="dimmed" ta="center">
                  {problema}
                </Text>
              )}
            </Stack>
          </Paper>
        </Grid.Col>
      </Grid>

      {operacao.modais}

      <Modal opened={limpar} onClose={() => setLimpar(false)} title="Desistir desta venda?">
        <Stack>
          <Text size="sm">Os itens e pagamentos lançados serão descartados. Nada foi gravado.</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setLimpar(false)}>
              Voltar
            </Button>
            <Button
              color="red"
              onClick={() => {
                setC(carrinhoVazio());
                setLimpar(false);
              }}
            >
              Descartar venda
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={concluida !== null}
        onClose={() => setConcluida(null)}
        title={concluida ? `Venda ${concluida.numero} finalizada` : ''}
        centered
      >
        {concluida && (
          <Stack>
            <SimpleGrid cols={concluida.troco > 0 ? 2 : 1}>
              <div>
                <Text size="sm" c="dimmed">
                  Total
                </Text>
                <Text fz={28} fw={700}>
                  {formatarPreco(concluida.total)}
                </Text>
              </div>
              {concluida.troco > 0 && (
                <div>
                  <Text size="sm" c="dimmed">
                    Troco
                  </Text>
                  <Text fz={28} fw={700} c="blue">
                    {formatarPreco(concluida.troco)}
                  </Text>
                </div>
              )}
            </SimpleGrid>
            <Text size="sm" c="dimmed">
              {concluida.quantidadeUnidades}{' '}
              {concluida.quantidadeUnidades === 1 ? 'unidade' : 'unidades'} ·{' '}
              {concluida.formasPagamento}
            </Text>
            <Group justify="flex-end">
              <Button variant="default" component={Link} to={`/vendas/${concluida.id}`}>
                Ver venda
              </Button>
              <Button onClick={() => setConcluida(null)} data-autofocus>
                Nova venda
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <Group justify="space-between">
      <Text size="sm" c="dimmed">
        {rotulo}
      </Text>
      <Text size="sm">{valor}</Text>
    </Group>
  );
}

const OPCOES_PARCELAS = Array.from({ length: PARCELAS_MAXIMAS }, (_, i) => ({
  value: String(i + 1),
  label: i === 0 ? 'À vista' : `${i + 1}x`,
}));

/**
 * Pagamentos: digita o valor (vazio = o que falta) e toca na forma. Em dinheiro, um valor
 * maior que o que falta vira "recebido", e a diferença é o troco.
 */
function Pagamentos({
  formas,
  carregando,
  linhas,
  vales,
  falta,
  aoMudar,
  aoMudarVales,
}: {
  formas: FormaPagamentoDto[];
  carregando: boolean;
  linhas: LinhaPagamento[];
  vales: (LinhaVale & { valor: number })[];
  falta: number;
  aoMudar: (linhas: LinhaPagamento[]) => void;
  aoMudarVales: (vales: LinhaVale[]) => void;
}) {
  const [valor, setValor] = useState('');
  const [parcelas, setParcelas] = useState('1');
  const nome = new Map(formas.map((f) => [f.id, f.nome]));
  const temCredito = formas.some((f) => f.tipo === 'CREDITO');

  const lancar = (forma: FormaPagamentoDto) => {
    if (falta <= 0) {
      avisarErro(new Error('O total já está pago.'));
      return;
    }
    const digitado = valor.trim() === '' ? falta : lerPreco(valor);
    if (digitado === null || digitado <= 0) {
      avisarErro(new Error('Valor inválido (ex.: 49,90).'));
      return;
    }
    let pago = digitado;
    let recebido: number | null = null;
    if (digitado > falta) {
      if (forma.tipo !== 'DINHEIRO') {
        avisarErro(
          new Error(`O valor passa do que falta (${formatarPreco(falta)}). Troco só em dinheiro.`),
        );
        return;
      }
      pago = falta;
      recebido = digitado;
    }
    aoMudar([
      ...linhas,
      {
        id: crypto.randomUUID(),
        formaPagamentoId: forma.id,
        valor: pago,
        parcelas: forma.tipo === 'CREDITO' ? Number(parcelas) : 1,
        valorRecebido: recebido,
      },
    ]);
    setValor('');
    setParcelas('1');
  };

  if (carregando) return <Loader size="sm" />;
  return (
    <Stack gap="xs">
      {vales.map((v) => (
        <Group key={v.devolucaoId} justify="space-between" wrap="nowrap">
          <div>
            <Text size="sm">Vale-troca nº {v.numero}</Text>
            {v.valor < v.saldo && (
              <Text size="xs" c="dimmed">
                Fica {formatarPreco(v.saldo - v.valor)} no vale
              </Text>
            )}
          </div>
          <Group gap={4} wrap="nowrap">
            <Text size="sm" fw={500}>
              {formatarPreco(v.valor)}
            </Text>
            <ActionIcon
              variant="subtle"
              color="red"
              size="sm"
              aria-label={`Remover vale ${v.numero}`}
              onClick={() => aoMudarVales(vales.filter((x) => x.devolucaoId !== v.devolucaoId))}
            >
              <IconX size={14} />
            </ActionIcon>
          </Group>
        </Group>
      ))}
      {linhas.map((p) => (
        <Group key={p.id} justify="space-between" wrap="nowrap">
          <div>
            <Text size="sm">
              {nome.get(p.formaPagamentoId) ?? 'Forma removida'}
              {p.parcelas > 1 && ` · ${p.parcelas}x`}
            </Text>
            {p.valorRecebido !== null && (
              <Text size="xs" c="dimmed">
                recebido {formatarPreco(p.valorRecebido)}
              </Text>
            )}
          </div>
          <Group gap={4} wrap="nowrap">
            <Text size="sm" fw={500}>
              {formatarPreco(p.valor)}
            </Text>
            <ActionIcon
              variant="subtle"
              color="red"
              size="sm"
              aria-label={`Remover pagamento ${nome.get(p.formaPagamentoId)}`}
              onClick={() => aoMudar(linhas.filter((l) => l !== p))}
            >
              <IconX size={14} />
            </ActionIcon>
          </Group>
        </Group>
      ))}
      {falta > 0 && (
        <>
          <Group justify="space-between">
            <Text size="sm" c="red">
              Falta pagar
            </Text>
            <Text size="sm" c="red" fw={600} data-testid="falta-pagar">
              {formatarPreco(falta)}
            </Text>
          </Group>
          <Group gap="xs" align="flex-end" wrap="nowrap">
            <TextInput
              label="Valor"
              aria-label="Valor do pagamento"
              placeholder={formatarPreco(falta)}
              value={valor}
              onChange={(e) => setValor(e.currentTarget.value)}
              style={{ flex: 1 }}
            />
            {temCredito && (
              <Select
                label="Parcelas"
                aria-label="Parcelas no crédito"
                w={100}
                data={OPCOES_PARCELAS}
                value={parcelas}
                onChange={(v) => setParcelas(v ?? '1')}
                allowDeselect={false}
              />
            )}
          </Group>
          <SimpleGrid cols={2} spacing="xs">
            {formas.map((f) => (
              <Button key={f.id} variant="light" size="sm" onClick={() => lancar(f)}>
                {f.nome}
              </Button>
            ))}
          </SimpleGrid>
          <UsarVale usados={vales} aoUsar={(v) => aoMudarVales([...vales, v])} />
        </>
      )}
      {falta < 0 && (
        <Text size="sm" c="red">
          Os pagamentos passam do total em {formatarPreco(-falta)}. Remova um pagamento.
        </Text>
      )}
    </Stack>
  );
}

/** Vale-troca: digita o número, confere o saldo e usa até o que falta pagar (sem troco). */
function UsarVale({ usados, aoUsar }: { usados: LinhaVale[]; aoUsar: (v: LinhaVale) => void }) {
  const [aberto, setAberto] = useState(false);
  const [numero, setNumero] = useState('');
  const [buscando, setBuscando] = useState(false);
  if (!aberto) {
    return (
      <Button variant="subtle" size="xs" onClick={() => setAberto(true)}>
        Pagar com vale-troca
      </Button>
    );
  }
  const usar = async () => {
    setBuscando(true);
    try {
      const v = await api<ValeTrocaDto>('/devolucoes/vale', { consulta: { numero } });
      if (usados.some((u) => u.devolucaoId === v.devolucaoId)) {
        throw new Error(`O vale ${v.numero} já está nesta venda.`);
      }
      if (v.saldo <= 0) throw new Error(`O vale ${v.numero} já foi todo usado.`);
      aoUsar({ devolucaoId: v.devolucaoId, numero: v.numero, saldo: v.saldo });
      setNumero('');
      setAberto(false);
    } catch (e) {
      avisarErro(e);
    } finally {
      setBuscando(false);
    }
  };
  return (
    <Group gap="xs" align="flex-end" wrap="nowrap">
      <TextInput
        label="Nº do vale-troca"
        value={numero}
        onChange={(e) => setNumero(e.currentTarget.value.replace(/\D/g, ''))}
        style={{ flex: 1 }}
        data-autofocus
        onKeyDown={(e) => {
          if (e.key === 'Enter' && numero) void usar();
        }}
      />
      <Button loading={buscando} disabled={!numero} onClick={() => void usar()}>
        Usar
      </Button>
    </Group>
  );
}
