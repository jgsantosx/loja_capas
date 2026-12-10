import { Group, Pagination, Text } from '@mantine/core';

interface Props {
  total: number;
  pagina: number;
  porPagina: number;
  aoMudar: (pagina: number) => void;
}

export function Paginacao({ total, pagina, porPagina, aoMudar }: Props) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  return (
    <Group justify="space-between" mt="sm">
      <Text size="sm" c="dimmed">
        {total === 1 ? '1 item' : `${total} itens`}
      </Text>
      {paginas > 1 && <Pagination total={paginas} value={pagina} onChange={aoMudar} size="sm" />}
    </Group>
  );
}
