import type { ConferenciaDto } from '@loja/shared';
import { Alert, Anchor, Button, Group, Paper, Stack, Table, Text, Title } from '@mantine/core';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api, mensagemDeErro } from '../../api/cliente';
import { dataHora } from '../../api/estoque';

/**
 * Conferência do estoque (regra E3): o saldo de cada item tem que ser igual à soma do
 * histórico de movimentações. Qualquer diferença indica alteração fora do sistema.
 */
export function Conferencia() {
  const conferir = useMutation({ mutationFn: () => api<ConferenciaDto>('/estoque/conferencia') });
  const r = conferir.data;
  return (
    <Stack>
      <Title order={2}>Conferência do estoque</Title>
      <Text c="dimmed" size="sm">
        Confere, em todas as lojas, se o saldo de cada item bate com o histórico de entradas,
        saídas, vendas e ajustes. Deve sempre dar &quot;nenhuma divergência&quot;.
      </Text>
      <Group>
        <Button loading={conferir.isPending} onClick={() => conferir.mutate()}>
          Conferir agora
        </Button>
      </Group>
      {conferir.isError && <Alert color="red">{mensagemDeErro(conferir.error)}</Alert>}
      {r && r.divergencias.length === 0 && (
        <Alert color="green" title="Nenhuma divergência">
          {r.saldosVerificados} saldos conferidos em {dataHora(r.verificadoEm)}.
        </Alert>
      )}
      {r && r.divergencias.length > 0 && (
        <>
          <Alert color="red" title={`${r.divergencias.length} divergências`}>
            Estes saldos não batem com o histórico. Anote os itens e procure o suporte antes de
            corrigir por inventário.
          </Alert>
          <Paper withBorder>
            <Table.ScrollContainer minWidth={640}>
              <Table verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Loja</Table.Th>
                    <Table.Th>Item</Table.Th>
                    <Table.Th ta="right">Saldo</Table.Th>
                    <Table.Th ta="right">Soma do histórico</Table.Th>
                    <Table.Th ta="right">Último registro</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {r.divergencias.map((d) => (
                    <Table.Tr key={`${d.loja.id}-${d.variacao.id}`}>
                      <Table.Td>{d.loja.nome}</Table.Td>
                      <Table.Td>
                        <Anchor component={Link} to={`/produtos/${d.variacao.produtoId}`} size="sm">
                          {d.variacao.descricao}
                        </Anchor>
                        <Text size="xs" c="dimmed" ff="monospace">
                          {d.variacao.sku}
                        </Text>
                      </Table.Td>
                      <Table.Td ta="right">{d.saldo}</Table.Td>
                      <Table.Td ta="right">{d.somaMovimentacoes}</Table.Td>
                      <Table.Td ta="right">{d.ultimoSaldoApos ?? '—'}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Paper>
        </>
      )}
    </Stack>
  );
}
