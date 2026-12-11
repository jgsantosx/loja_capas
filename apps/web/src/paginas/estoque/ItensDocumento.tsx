import { formatarPreco, lerPreco, QUANTIDADE_MAXIMA } from '@loja/shared';
import { ActionIcon, Group, NumberInput, Table, Text, TextInput } from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import type { ItemEscolhido } from '../../api/estoque';
import { textoPreco } from '../../componentes/preco';

export interface LinhaItem {
  item: ItemEscolhido;
  quantidade: number | string;
  /** Custo de uma unidade, como digitado ("12,50"). Só nas entradas. */
  custo: string;
}

/** Acrescenta o item; se já está na lista, soma 1 (leitor de código de barras). */
export function adicionarItem(linhas: LinhaItem[], item: ItemEscolhido): LinhaItem[] {
  const existente = linhas.find((l) => l.item.id === item.id);
  if (existente) {
    return linhas.map((l) =>
      l === existente ? { ...l, quantidade: (Number(l.quantidade) || 0) + 1 } : l,
    );
  }
  const custo = item.custoMedio ? textoPreco(item.custoMedio) : '';
  return [...linhas, { item, quantidade: 1, custo }];
}

const quantidadeValida = (q: number | string) =>
  typeof q === 'number' && Number.isInteger(q) && q >= 1 && q <= QUANTIDADE_MAXIMA;

/** Primeiro problema da lista, em texto para o usuário; `null` se está tudo certo. */
export function erroNosItens(linhas: LinhaItem[], comCusto: boolean): string | null {
  if (linhas.length === 0) return 'Adicione ao menos um item.';
  for (const l of linhas) {
    if (!quantidadeValida(l.quantidade)) {
      return `Quantidade inválida em ${l.item.sku}: use um número inteiro de 1 a 100.000.`;
    }
    if (comCusto && lerPreco(l.custo) === null) {
      return `Informe o custo unitário de ${l.item.sku} (ex.: 12,50).`;
    }
  }
  return null;
}

interface Props {
  linhas: LinhaItem[];
  aoMudar: (linhas: LinhaItem[]) => void;
  comCusto?: boolean;
  /** Saída: avisa quando a quantidade passa do saldo. */
  avisarSaldo?: boolean;
}

export function ItensDocumento({ linhas, aoMudar, comCusto = false, avisarSaldo = false }: Props) {
  const alterar = (i: number, mudanca: Partial<LinhaItem>) =>
    aoMudar(linhas.map((l, j) => (j === i ? { ...l, ...mudanca } : l)));
  const unidades = linhas.reduce((s, l) => s + (Number(l.quantidade) || 0), 0);
  const total = linhas.reduce(
    (s, l) => s + (Number(l.quantidade) || 0) * (lerPreco(l.custo) ?? 0),
    0,
  );

  if (linhas.length === 0) {
    return (
      <Text c="dimmed" ta="center" py="lg" size="sm">
        Nenhum item. Leia o código de barras ou busque o produto acima.
      </Text>
    );
  }
  return (
    <>
      <Table.ScrollContainer minWidth={comCusto ? 760 : 560}>
        <Table verticalSpacing="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Item</Table.Th>
              <Table.Th ta="right">Em estoque</Table.Th>
              <Table.Th w={120}>Quantidade</Table.Th>
              {comCusto && <Table.Th w={130}>Custo unitário</Table.Th>}
              {comCusto && <Table.Th ta="right">Total</Table.Th>}
              <Table.Th w={40} />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {linhas.map((l, i) => {
              const q = Number(l.quantidade) || 0;
              const fica = l.item.saldo - q;
              const custo = lerPreco(l.custo);
              return (
                <Table.Tr key={l.item.id}>
                  <Table.Td>
                    <Text size="sm">{l.item.descricao}</Text>
                    <Text size="xs" c="dimmed" ff="monospace">
                      {l.item.sku}
                    </Text>
                  </Table.Td>
                  <Table.Td ta="right">
                    <Text size="sm">{l.item.saldo}</Text>
                    {avisarSaldo && fica < 0 && (
                      <Text size="xs" c="red">
                        fica {fica}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>
                    <NumberInput
                      aria-label={`Quantidade de ${l.item.sku}`}
                      size="xs"
                      min={1}
                      max={QUANTIDADE_MAXIMA}
                      allowDecimal={false}
                      allowNegative={false}
                      value={l.quantidade}
                      onChange={(v) => alterar(i, { quantidade: v })}
                      error={!quantidadeValida(l.quantidade)}
                    />
                  </Table.Td>
                  {comCusto && (
                    <Table.Td>
                      <TextInput
                        aria-label={`Custo de ${l.item.sku}`}
                        size="xs"
                        leftSection={<Text size="xs">R$</Text>}
                        placeholder="0,00"
                        value={l.custo}
                        onChange={(e) => alterar(i, { custo: e.currentTarget.value })}
                        error={l.custo !== '' && custo === null}
                      />
                    </Table.Td>
                  )}
                  {comCusto && (
                    <Table.Td ta="right">
                      <Text size="sm">{custo === null ? '—' : formatarPreco(custo * q)}</Text>
                    </Table.Td>
                  )}
                  <Table.Td>
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      aria-label={`Remover ${l.item.sku}`}
                      onClick={() => aoMudar(linhas.filter((_, j) => j !== i))}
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
      <Group justify="flex-end" gap="lg">
        <Text size="sm" c="dimmed">
          {linhas.length} {linhas.length === 1 ? 'item' : 'itens'} · {unidades}{' '}
          {unidades === 1 ? 'unidade' : 'unidades'}
        </Text>
        {comCusto && (
          <Text size="sm" fw={600}>
            Total {formatarPreco(total)}
          </Text>
        )}
      </Group>
    </>
  );
}
