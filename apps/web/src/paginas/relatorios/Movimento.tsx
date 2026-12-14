import { formatarData, type MovimentoEstoqueDto, rotuloLinhaMovimento } from '@loja/shared';
import { Alert, Group, Loader, Stack, Table, Text, Title } from '@mantine/core';
import { mensagemDeErro } from '../../api/cliente';
import { useRelatorio } from '../../api/relatorios';
import { dinheiro, inteiro, NUMERO, useFiltrosRelatorio } from './comum';

/** "+5", "−3", "0" (com o sinal de menos tipográfico). */
function comSinal(n: number, formatar: (n: number) => string = inteiro): string {
  if (n === 0) return formatar(0);
  return `${n > 0 ? '+' : '−'}${formatar(Math.abs(n))}`;
}

export function Movimento() {
  const f = useFiltrosRelatorio();
  const consulta = useRelatorio<MovimentoEstoqueDto>(
    'movimento',
    { ...f.periodo, ...f.itens },
    f.periodoValido,
  );
  const dados = consulta.data;
  if (consulta.isError) return <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>;
  if (!dados) return f.periodoValido ? <Loader /> : null;
  const totalCompras = dados.comprasPorFornecedor.reduce((s, c) => s + c.valor, 0);

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={4}>Movimento do estoque</Title>
        {consulta.isFetching && <Loader size="sm" />}
      </Group>
      <Table.ScrollContainer minWidth={340}>
        <Table striped>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Movimento</Table.Th>
              <Table.Th style={NUMERO}>Unidades</Table.Th>
              <Table.Th style={NUMERO}>Custo</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            <Table.Tr fw={600}>
              <Table.Td>Saldo no início ({formatarData(dados.periodo.de)})</Table.Td>
              <Table.Td style={NUMERO}>{inteiro(dados.saldoInicial)}</Table.Td>
              <Table.Td />
            </Table.Tr>
            {dados.linhas.length === 0 && (
              <Table.Tr>
                <Table.Td colSpan={3}>
                  <Text size="sm" c="dimmed">
                    Nenhuma movimentação no período.
                  </Text>
                </Table.Td>
              </Table.Tr>
            )}
            {dados.linhas.map((l) => (
              <Table.Tr key={`${l.tipo}-${l.motivo ?? ''}`}>
                <Table.Td>{rotuloLinhaMovimento(l)}</Table.Td>
                <Table.Td style={NUMERO}>{comSinal(l.unidades)}</Table.Td>
                <Table.Td style={NUMERO}>{comSinal(l.custo, dinheiro)}</Table.Td>
              </Table.Tr>
            ))}
            <Table.Tr fw={600}>
              <Table.Td>Saldo no fim ({formatarData(dados.periodo.ate)})</Table.Td>
              <Table.Td style={NUMERO}>{inteiro(dados.saldoFinal)}</Table.Td>
              <Table.Td />
            </Table.Tr>
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      <Text size="xs" c="dimmed">
        Cada movimentação conta na data em que aconteceu: uma venda cancelada aparece em
        &quot;Vendas&quot; no dia da venda e em &quot;Vendas canceladas&quot; no dia do
        cancelamento. Por isso o saldo inicial mais o movimento dá o saldo final (a soma de todos os
        saldos, inclusive os negativos). O custo é o de cada movimentação (o custo médio na hora, ou
        o da nota nas entradas).
      </Text>

      <Title order={4} mt="md">
        Compras por fornecedor
      </Title>
      {dados.comprasPorFornecedor.length === 0 ? (
        <Text c="dimmed">Nenhuma entrada no período.</Text>
      ) : (
        <Table.ScrollContainer minWidth={340}>
          <Table striped>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Fornecedor</Table.Th>
                <Table.Th style={NUMERO}>Entradas</Table.Th>
                <Table.Th style={NUMERO}>Unidades</Table.Th>
                <Table.Th style={NUMERO}>Valor</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {dados.comprasPorFornecedor.map((c) => (
                <Table.Tr key={c.fornecedor?.id ?? 'nenhum'}>
                  <Table.Td>{c.fornecedor?.nome ?? 'Sem fornecedor'}</Table.Td>
                  <Table.Td style={NUMERO}>{inteiro(c.entradas)}</Table.Td>
                  <Table.Td style={NUMERO}>{inteiro(c.unidades)}</Table.Td>
                  <Table.Td style={NUMERO}>{dinheiro(c.valor)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
            <Table.Tfoot>
              <Table.Tr fw={600}>
                <Table.Td colSpan={3}>Total</Table.Td>
                <Table.Td style={NUMERO}>{dinheiro(totalCompras)}</Table.Td>
              </Table.Tr>
            </Table.Tfoot>
          </Table>
        </Table.ScrollContainer>
      )}
      <Text size="xs" c="dimmed">
        Entradas confirmadas no período, pelo custo da nota; as canceladas não contam.
      </Text>
    </Stack>
  );
}
