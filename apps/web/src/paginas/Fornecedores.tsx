import { criarFornecedorSchema, type FornecedorDto, type Pagina, UFS } from '@loja/shared';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Modal,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { useDebouncedValue } from '@mantine/hooks';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, mensagemDeErro } from '../api/cliente';
import { useMutacao } from '../componentes/avisos';
import { Paginacao } from '../componentes/Paginacao';
import { usePode } from '../sessao/sessao';

const POR_PAGINA = 50;

function formatarDocumento(d: string | null): string {
  if (!d) return '—';
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return d.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
}

function formatarTelefone(t: string | null): string {
  if (!t) return '';
  return t.length === 11
    ? t.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3')
    : t.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3');
}

export function Fornecedores() {
  const pode = usePode('cadastros.gerenciar');
  const [busca, setBusca] = useState('');
  const [termo] = useDebouncedValue(busca, 300);
  const [situacao, setSituacao] = useState('ativos');
  const [pagina, setPagina] = useState(1);
  const [editando, setEditando] = useState<FornecedorDto | 'novo' | null>(null);

  const consulta = useQuery({
    queryKey: ['fornecedores', termo, situacao, pagina],
    queryFn: () =>
      api<Pagina<FornecedorDto>>('/fornecedores', {
        consulta: {
          busca: termo,
          ativo: situacao === 'todos' ? undefined : situacao === 'ativos',
          pagina,
          porPagina: POR_PAGINA,
        },
      }),
    placeholderData: keepPreviousData,
    enabled: pode,
  });

  if (!pode) return <Alert color="yellow">Você não tem permissão para ver fornecedores.</Alert>;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Fornecedores</Title>
        <Button leftSection={<IconPlus size={16} />} onClick={() => setEditando('novo')}>
          Novo fornecedor
        </Button>
      </Group>
      <Group>
        <TextInput
          leftSection={<IconSearch size={16} />}
          placeholder="Nome, cidade ou CPF/CNPJ"
          value={busca}
          onChange={(e) => {
            setBusca(e.currentTarget.value);
            setPagina(1);
          }}
          w={320}
        />
        <SegmentedControl
          value={situacao}
          onChange={(v) => {
            setSituacao(v);
            setPagina(1);
          }}
          data={[
            { value: 'ativos', label: 'Ativos' },
            { value: 'inativos', label: 'Inativos' },
            { value: 'todos', label: 'Todos' },
          ]}
        />
      </Group>
      {consulta.isError ? (
        <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>
      ) : (
        <Paper withBorder>
          <Table.ScrollContainer minWidth={700}>
            <Table highlightOnHover verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Fornecedor</Table.Th>
                  <Table.Th>CPF/CNPJ</Table.Th>
                  <Table.Th>Contato</Table.Th>
                  <Table.Th>Cidade</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {consulta.data?.itens.map((f) => (
                  <Table.Tr key={f.id}>
                    <Table.Td>
                      <Group gap="xs">
                        <Text size="sm" fw={500}>
                          {f.nomeFantasia ?? f.razaoSocial}
                        </Text>
                        {!f.ativo && (
                          <Badge color="gray" size="xs">
                            inativo
                          </Badge>
                        )}
                      </Group>
                      {f.nomeFantasia && (
                        <Text size="xs" c="dimmed">
                          {f.razaoSocial}
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{formatarDocumento(f.documento)}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">
                        {[formatarTelefone(f.whatsapp ?? f.telefone), f.email]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{[f.cidade, f.uf].filter(Boolean).join('/') || '—'}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Group gap="xs" justify="flex-end" wrap="nowrap">
                        <Anchor component={Link} to={`/produtos?fornecedorId=${f.id}`} size="sm">
                          Produtos
                        </Anchor>
                        <Button size="compact-xs" variant="subtle" onClick={() => setEditando(f)}>
                          Editar
                        </Button>
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          {consulta.data?.total === 0 && (
            <Text c="dimmed" ta="center" py="xl">
              Nenhum fornecedor encontrado.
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
      <Modal
        opened={editando !== null}
        onClose={() => setEditando(null)}
        title={editando === 'novo' ? 'Novo fornecedor' : 'Editar fornecedor'}
        size="lg"
      >
        {editando !== null && (
          <FormFornecedor
            fornecedor={editando === 'novo' ? null : editando}
            aoConcluir={() => setEditando(null)}
          />
        )}
      </Modal>
    </Stack>
  );
}

function FormFornecedor({
  fornecedor,
  aoConcluir,
}: {
  fornecedor: FornecedorDto | null;
  aoConcluir: () => void;
}) {
  const f = fornecedor;
  const form = useForm({
    initialValues: {
      razaoSocial: f?.razaoSocial ?? '',
      nomeFantasia: f?.nomeFantasia ?? '',
      documento: f?.documento ?? '',
      telefone: f?.telefone ?? '',
      whatsapp: f?.whatsapp ?? '',
      email: f?.email ?? '',
      cep: f?.cep ?? '',
      logradouro: f?.logradouro ?? '',
      numero: f?.numero ?? '',
      complemento: f?.complemento ?? '',
      bairro: f?.bairro ?? '',
      cidade: f?.cidade ?? '',
      uf: f?.uf ?? '',
      observacoes: f?.observacoes ?? '',
    },
    validate: schemaResolver(criarFornecedorSchema, { sync: true }),
  });
  const [ativo, setAtivo] = useState(f?.ativo ?? true);
  const salvar = useMutacao(
    (v: typeof form.values) =>
      f
        ? api<FornecedorDto>(`/fornecedores/${f.id}`, { metodo: 'PATCH', corpo: { ...v, ativo } })
        : api<FornecedorDto>('/fornecedores', { metodo: 'POST', corpo: v }),
    { invalidar: [['fornecedores']], sucesso: 'Fornecedor salvo.', aoConcluir },
  );
  const campo = (nome: keyof typeof form.values) => form.getInputProps(nome);

  return (
    <form onSubmit={form.onSubmit((v) => salvar.mutate(v))}>
      <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label="Razão social / nome" withAsterisk {...campo('razaoSocial')} />
          <TextInput label="Nome fantasia" {...campo('nomeFantasia')} />
          <TextInput label="CPF ou CNPJ" {...campo('documento')} />
          <TextInput label="E-mail" {...campo('email')} />
          <TextInput label="Telefone" {...campo('telefone')} />
          <TextInput label="WhatsApp" {...campo('whatsapp')} />
          <TextInput label="CEP" {...campo('cep')} />
          <TextInput label="Logradouro" {...campo('logradouro')} />
          <TextInput label="Número" {...campo('numero')} />
          <TextInput label="Complemento" {...campo('complemento')} />
          <TextInput label="Bairro" {...campo('bairro')} />
          <TextInput label="Cidade" {...campo('cidade')} />
          <Select label="UF" clearable searchable data={[...UFS]} {...campo('uf')} />
        </SimpleGrid>
        <Textarea label="Observações" autosize minRows={2} {...campo('observacoes')} />
        <Group justify="space-between">
          {f ? (
            <Switch
              label="Ativo"
              checked={ativo}
              onChange={(e) => setAtivo(e.currentTarget.checked)}
            />
          ) : (
            <span />
          )}
          <Button type="submit" loading={salvar.isPending}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
