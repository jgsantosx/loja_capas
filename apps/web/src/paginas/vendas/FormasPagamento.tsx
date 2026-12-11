import {
  type FormaPagamentoDto,
  ROTULOS_TIPO_PAGAMENTO,
  TIPOS_PAGAMENTO,
  type TipoPagamento,
} from '@loja/shared';
import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  Paper,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, mensagemDeErro } from '../../api/cliente';
import { useMutacao } from '../../componentes/avisos';
import { usePode } from '../../sessao/sessao';

const OPCOES_TIPO = TIPOS_PAGAMENTO.map((t) => ({ value: t, label: ROTULOS_TIPO_PAGAMENTO[t] }));

export function FormasPagamento() {
  const pode = usePode('cadastros.gerenciar');
  const lista = useQuery({
    queryKey: ['vendas', 'formas'],
    queryFn: () => api<FormaPagamentoDto[]>('/formas-pagamento'),
  });
  const [editando, setEditando] = useState<FormaPagamentoDto | 'nova' | null>(null);

  return (
    <Stack>
      <Group justify="space-between">
        <div>
          <Title order={2}>Formas de pagamento</Title>
          <Text c="dimmed" size="sm">
            O tipo define as regras: troco só em dinheiro, parcelas só no cartão de crédito.
          </Text>
        </div>
        {pode && <Button onClick={() => setEditando('nova')}>Nova forma</Button>}
      </Group>
      {lista.isPending ? (
        <Loader />
      ) : lista.isError ? (
        <Alert color="red">{mensagemDeErro(lista.error)}</Alert>
      ) : (
        <Paper withBorder maw={640}>
          <Table highlightOnHover verticalSpacing="xs">
            <Table.Tbody>
              {lista.data.map((f) => (
                <Table.Tr key={f.id}>
                  <Table.Td>
                    <Group gap="xs">
                      <Text size="sm">{f.nome}</Text>
                      {!f.ativo && (
                        <Badge color="gray" size="xs">
                          inativa
                        </Badge>
                      )}
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" c="dimmed">
                      {ROTULOS_TIPO_PAGAMENTO[f.tipo]}
                    </Text>
                  </Table.Td>
                  <Table.Td ta="right">
                    {pode && (
                      <Button size="compact-xs" variant="subtle" onClick={() => setEditando(f)}>
                        Editar
                      </Button>
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>
      )}
      <Modal
        opened={editando !== null}
        onClose={() => setEditando(null)}
        title={editando === 'nova' ? 'Nova forma de pagamento' : 'Editar forma de pagamento'}
      >
        {editando !== null && (
          <FormForma
            forma={editando === 'nova' ? null : editando}
            aoConcluir={() => setEditando(null)}
          />
        )}
      </Modal>
    </Stack>
  );
}

function FormForma({
  forma,
  aoConcluir,
}: {
  forma: FormaPagamentoDto | null;
  aoConcluir: () => void;
}) {
  const form = useForm({
    initialValues: {
      nome: forma?.nome ?? '',
      tipo: (forma?.tipo ?? 'OUTROS') as TipoPagamento,
      ativo: forma?.ativo ?? true,
    },
    validate: { nome: (v) => (v.trim().length >= 2 ? null : 'Informe o nome') },
  });
  const salvar = useMutacao(
    (v: typeof form.values) =>
      forma
        ? api(`/formas-pagamento/${forma.id}`, {
            metodo: 'PATCH',
            corpo: { nome: v.nome, ativo: v.ativo },
          })
        : api('/formas-pagamento', { metodo: 'POST', corpo: { nome: v.nome, tipo: v.tipo } }),
    { invalidar: [['vendas']], sucesso: 'Salvo.', aoConcluir },
  );
  return (
    <form onSubmit={form.onSubmit((v) => salvar.mutate(v))}>
      <Stack>
        <TextInput
          label="Nome"
          placeholder="Ex.: Vale-presente"
          data-autofocus
          {...form.getInputProps('nome')}
        />
        <Select
          label="Tipo"
          data={OPCOES_TIPO}
          allowDeselect={false}
          disabled={!!forma}
          description={forma ? 'O tipo não muda depois de criado.' : undefined}
          {...form.getInputProps('tipo')}
        />
        {forma && <Switch label="Ativa" {...form.getInputProps('ativo', { type: 'checkbox' })} />}
        <Group justify="flex-end">
          <Button type="submit" loading={salvar.isPending}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
