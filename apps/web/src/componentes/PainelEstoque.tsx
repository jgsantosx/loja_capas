import {
  formatarPreco,
  type MovimentacaoDto,
  type OrigemMovimentacao,
  type Pagina,
  type TipoMovimentacao,
} from '@loja/shared';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Loader,
  NumberInput,
  Paper,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, mensagemDeErro } from '../api/cliente';
import { comSinal, CONSULTAS_ESTOQUE, dataHora, type SaldosDto } from '../api/estoque';
import { usePode, useSessaoAtiva } from '../sessao/sessao';
import { useMutacao } from './avisos';
import { Paginacao } from './Paginacao';

const POR_PAGINA = 20;

const ROTULOS_TIPO: Record<TipoMovimentacao, [string, string]> = {
  ENTRADA: ['teal', 'entrada'],
  SAIDA: ['orange', 'saída'],
  AJUSTE: ['blue', 'ajuste'],
  ESTORNO: ['gray', 'cancelamento'],
  VENDA: ['grape', 'venda'],
  DEVOLUCAO: ['lime', 'devolução'],
};

const ROTAS_ORIGEM: Partial<Record<OrigemMovimentacao, string>> = {
  ENTRADA: '/estoque/entradas',
  SAIDA: '/estoque/saidas',
  INVENTARIO: '/estoque/inventarios',
  VENDA: '/vendas',
  DEVOLUCAO: '/devolucoes',
};

/** Estoque de um SKU: saldo em cada loja, ajustes da loja ativa e extrato de movimentações. */
export function PainelEstoque({ variacaoId }: { variacaoId: string }) {
  const sessao = useSessaoAtiva();
  const podeMovimentar = usePode('estoque.movimentar');
  const [pagina, setPagina] = useState(1);
  const saldos = useQuery({
    queryKey: ['estoque', 'saldos', variacaoId],
    queryFn: () => api<SaldosDto>(`/estoque/variacoes/${variacaoId}`),
  });
  const extrato = useQuery({
    queryKey: ['estoque', 'extrato', variacaoId, pagina],
    queryFn: () =>
      api<Pagina<MovimentacaoDto>>(`/estoque/variacoes/${variacaoId}/movimentacoes`, {
        consulta: { pagina, porPagina: POR_PAGINA },
      }),
    enabled: sessao.lojaAtiva !== null,
    placeholderData: keepPreviousData,
  });

  if (saldos.isPending) return <Loader size="sm" />;
  if (saldos.isError) return <Alert color="red">{mensagemDeErro(saldos.error)}</Alert>;
  const ativa = saldos.data.lojas.find((l) => l.loja.id === sessao.lojaAtiva?.id);
  const verCusto = saldos.data.lojas.some((l) => l.custoMedio !== null);

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        {saldos.data.variacao.descricao} ·{' '}
        <Text span ff="monospace" size="sm">
          {saldos.data.variacao.sku}
        </Text>
      </Text>
      <Paper withBorder>
        <Table verticalSpacing="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Loja</Table.Th>
              <Table.Th ta="right">Saldo</Table.Th>
              <Table.Th ta="right">Mín. / máx.</Table.Th>
              <Table.Th>Local</Table.Th>
              {verCusto && <Table.Th ta="right">Custo médio</Table.Th>}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {saldos.data.lojas.map((l) => (
              <Table.Tr key={l.loja.id} fw={l === ativa ? 600 : undefined}>
                <Table.Td>{l.loja.nome}</Table.Td>
                <Table.Td ta="right">
                  <Text size="sm" c={l.quantidade < 0 ? 'red' : undefined} fw="inherit">
                    {l.quantidade}
                  </Text>
                </Table.Td>
                <Table.Td ta="right">
                  {l.minimo ?? '—'} / {l.maximo ?? '—'}
                </Table.Td>
                <Table.Td>{l.localizacao ?? '—'}</Table.Td>
                {verCusto && (
                  <Table.Td ta="right">
                    {l.custoMedio === null ? '—' : formatarPreco(l.custoMedio)}
                  </Table.Td>
                )}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Paper>

      {podeMovimentar && ativa && <AjustesLoja variacaoId={variacaoId} saldo={ativa} />}

      <Title order={5}>Histórico — {sessao.lojaAtiva?.nome}</Title>
      {extrato.isError && <Alert color="red">{mensagemDeErro(extrato.error)}</Alert>}
      {extrato.data && (
        <>
          <Paper withBorder>
            <Table.ScrollContainer minWidth={620}>
              <Table verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Data</Table.Th>
                    <Table.Th>Movimento</Table.Th>
                    <Table.Th ta="right">Qtd.</Table.Th>
                    <Table.Th ta="right">Saldo</Table.Th>
                    {verCusto && <Table.Th ta="right">Custo un.</Table.Th>}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {extrato.data.itens.map((m) => {
                    const rota = ROTAS_ORIGEM[m.origem.tipo];
                    return (
                      <Table.Tr key={m.id} c={m.estornada ? 'dimmed' : undefined}>
                        <Table.Td>
                          <Text size="sm">{dataHora(m.ocorridoEm)}</Text>
                          <Text size="xs" c="dimmed">
                            {m.usuario?.nome}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          <Group gap={6}>
                            <Badge size="xs" variant="light" color={ROTULOS_TIPO[m.tipo][0]}>
                              {ROTULOS_TIPO[m.tipo][1]}
                            </Badge>
                            {rota ? (
                              <Anchor component={Link} to={`${rota}/${m.origem.id}`} size="sm">
                                {m.origem.descricao}
                              </Anchor>
                            ) : (
                              <Text size="sm">{m.origem.descricao}</Text>
                            )}
                          </Group>
                          {m.estornada && (
                            <Text size="xs" c="dimmed">
                              cancelada depois
                            </Text>
                          )}
                          {m.autorizadoPor && (
                            <Text size="xs" c="orange">
                              saldo negativo autorizado por {m.autorizadoPor.nome}
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td ta="right">
                          <Text size="sm" c={m.quantidade > 0 ? 'teal' : 'red'}>
                            {comSinal(m.quantidade)}
                          </Text>
                        </Table.Td>
                        <Table.Td ta="right">{m.saldoApos}</Table.Td>
                        {verCusto && (
                          <Table.Td ta="right">
                            {m.custoUnitario === null ? '—' : formatarPreco(m.custoUnitario)}
                          </Table.Td>
                        )}
                      </Table.Tr>
                    );
                  })}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            {extrato.data.total === 0 && (
              <Text c="dimmed" ta="center" py="md" size="sm">
                Nenhuma movimentação nesta loja.
              </Text>
            )}
          </Paper>
          <Paginacao
            total={extrato.data.total}
            pagina={pagina}
            porPagina={POR_PAGINA}
            aoMudar={setPagina}
          />
        </>
      )}
    </Stack>
  );
}

function AjustesLoja({
  variacaoId,
  saldo,
}: {
  variacaoId: string;
  saldo: SaldosDto['lojas'][number];
}) {
  const [minimo, setMinimo] = useState<number | string>(saldo.minimo ?? '');
  const [maximo, setMaximo] = useState<number | string>(saldo.maximo ?? '');
  const [local, setLocal] = useState(saldo.localizacao ?? '');
  const salvar = useMutacao(
    () =>
      api<SaldosDto>(`/estoque/variacoes/${variacaoId}`, {
        metodo: 'PATCH',
        corpo: {
          minimo: minimo === '' ? null : Number(minimo),
          maximo: maximo === '' ? null : Number(maximo),
          localizacao: local,
        },
      }),
    { invalidar: CONSULTAS_ESTOQUE, sucesso: 'Estoque mínimo, máximo e local salvos.' },
  );
  return (
    <Group align="flex-end" gap="sm">
      <NumberInput
        label="Mínimo"
        w={100}
        min={0}
        allowDecimal={false}
        allowNegative={false}
        value={minimo}
        onChange={setMinimo}
      />
      <NumberInput
        label="Máximo"
        w={100}
        min={0}
        allowDecimal={false}
        allowNegative={false}
        value={maximo}
        onChange={setMaximo}
      />
      <TextInput
        label="Local na loja"
        placeholder="Ex.: gaveta 3"
        w={180}
        maxLength={40}
        value={local}
        onChange={(e) => setLocal(e.currentTarget.value)}
      />
      <Button variant="light" loading={salvar.isPending} onClick={() => salvar.mutate(undefined)}>
        Salvar
      </Button>
    </Group>
  );
}
