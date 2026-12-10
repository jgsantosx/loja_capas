import type { CorDto } from '@loja/shared';
import {
  Alert,
  Badge,
  Button,
  ColorInput,
  ColorSwatch,
  Group,
  Loader,
  Modal,
  Paper,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useState } from 'react';
import { type RotaLista, useLista } from '../api/cadastros';
import { api, mensagemDeErro } from '../api/cliente';
import { useMutacao } from '../componentes/avisos';
import { usePode } from '../sessao/sessao';

const TITULOS: Record<RotaLista, { titulo: string; item: string; ajuda: string }> = {
  marcas: {
    titulo: 'Marcas',
    item: 'marca',
    ajuda: 'Marca do acessório (quem fabrica a capinha), não a marca do aparelho.',
  },
  cores: { titulo: 'Cores', item: 'cor', ajuda: 'A cor aproximada ajuda a identificar na tela.' },
  materiais: { titulo: 'Materiais', item: 'material', ajuda: 'Material do produto.' },
};

type Item = CorDto | { id: string; nome: string; ativo: boolean; hex?: undefined };

/** Marcas de acessório, cores e materiais: mesma tela, rotas diferentes. */
export function ListaSimples({ rota }: { rota: RotaLista }) {
  const pode = usePode('cadastros.gerenciar');
  const lista = useLista<Item>(rota);
  const [editando, setEditando] = useState<Item | 'novo' | null>(null);
  const t = TITULOS[rota];
  const comCor = rota === 'cores';

  return (
    <Stack>
      <Group justify="space-between">
        <div>
          <Title order={2}>{t.titulo}</Title>
          <Text c="dimmed" size="sm">
            {t.ajuda}
          </Text>
        </div>
        {pode && <Button onClick={() => setEditando('novo')}>Nova {t.item}</Button>}
      </Group>
      {lista.isPending ? (
        <Loader />
      ) : lista.isError ? (
        <Alert color="red">{mensagemDeErro(lista.error)}</Alert>
      ) : (
        <Paper withBorder maw={640}>
          <Table highlightOnHover verticalSpacing="xs">
            <Table.Tbody>
              {lista.data.map((i) => (
                <Table.Tr key={i.id}>
                  <Table.Td>
                    <Group gap="xs">
                      {comCor && (
                        <ColorSwatch
                          size={16}
                          color={i.hex ?? 'transparent'}
                          withShadow={false}
                          style={{ border: '1px solid var(--mantine-color-gray-4)' }}
                        />
                      )}
                      <Text size="sm">{i.nome}</Text>
                      {!i.ativo && (
                        <Badge color="gray" size="xs">
                          inativo
                        </Badge>
                      )}
                    </Group>
                  </Table.Td>
                  <Table.Td ta="right">
                    {pode && (
                      <Button size="compact-xs" variant="subtle" onClick={() => setEditando(i)}>
                        Editar
                      </Button>
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          {lista.data.length === 0 && (
            <Text c="dimmed" ta="center" py="lg">
              Nada cadastrado.
            </Text>
          )}
        </Paper>
      )}
      <Modal
        opened={editando !== null}
        onClose={() => setEditando(null)}
        title={editando === 'novo' ? `Nova ${t.item}` : `Editar ${t.item}`}
      >
        {editando !== null && (
          <FormItem
            rota={rota}
            item={editando === 'novo' ? null : editando}
            aoConcluir={() => setEditando(null)}
          />
        )}
      </Modal>
    </Stack>
  );
}

function FormItem({
  rota,
  item,
  aoConcluir,
}: {
  rota: RotaLista;
  item: Item | null;
  aoConcluir: () => void;
}) {
  const comCor = rota === 'cores';
  const form = useForm({
    initialValues: { nome: item?.nome ?? '', hex: item?.hex ?? '', ativo: item?.ativo ?? true },
    validate: {
      nome: (v) => (v.trim() ? null : 'Informe o nome'),
      hex: (v) => (!v || /^#[0-9a-fA-F]{6}$/.test(v) ? null : 'Use o formato #RRGGBB'),
    },
  });
  const salvar = useMutacao(
    (v: typeof form.values) => {
      const corpo: Record<string, unknown> = { nome: v.nome };
      if (comCor) corpo.hex = v.hex || null;
      if (item) corpo.ativo = v.ativo;
      return item
        ? api(`/${rota}/${item.id}`, { metodo: 'PATCH', corpo })
        : api(`/${rota}`, { metodo: 'POST', corpo });
    },
    { invalidar: [[rota], ['catalogo']], sucesso: 'Salvo.', aoConcluir },
  );
  return (
    <form onSubmit={form.onSubmit((v) => salvar.mutate(v))}>
      <Stack>
        <TextInput label="Nome" data-autofocus {...form.getInputProps('nome')} />
        {comCor && (
          <ColorInput
            label="Cor aproximada"
            description="Vazio para transparente"
            format="hex"
            {...form.getInputProps('hex')}
          />
        )}
        {item && <Switch label="Ativo" {...form.getInputProps('ativo', { type: 'checkbox' })} />}
        <Group justify="flex-end">
          <Button type="submit" loading={salvar.isPending}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
