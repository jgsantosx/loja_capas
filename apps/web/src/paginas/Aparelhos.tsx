import type { MarcaAparelhoDto, ModeloAparelhoDto, Pagina } from '@loja/shared';
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Modal,
  NumberInput,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  TagsInput,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDebouncedValue } from '@mantine/hooks';
import { IconSearch, IconX } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { opcoes, useConectores, useMarcasAparelho } from '../api/cadastros';
import { api, mensagemDeErro } from '../api/cliente';
import { useMutacao } from '../componentes/avisos';
import { Paginacao } from '../componentes/Paginacao';
import { usePode } from '../sessao/sessao';

const POR_PAGINA = 50;
const INVALIDAR = [['modelos'], ['modelos-opcoes'], ['catalogo']];

type Edicao =
  | { tipo: 'marca' }
  | { tipo: 'modelo'; modelo: ModeloAparelhoDto | null }
  | { tipo: 'apelidos'; modeloId: string };

/**
 * Catálogo de aparelhos: o padrão (mantido pelo sistema, só leitura) e os modelos próprios da
 * loja. Apelidos ajudam a busca ("13 PM", "S24U") e podem ser acrescentados a qualquer modelo.
 */
export function Aparelhos() {
  const pode = usePode('cadastros.gerenciar');
  const marcas = useMarcasAparelho();
  const [busca, setBusca] = useState('');
  const [termo] = useDebouncedValue(busca, 300);
  const [marcaId, setMarcaId] = useState<string | null>(null);
  const [pagina, setPagina] = useState(1);
  const [edicao, setEdicao] = useState<Edicao | null>(null);

  const consulta = useQuery({
    queryKey: ['modelos', termo, marcaId, pagina],
    queryFn: () =>
      api<Pagina<ModeloAparelhoDto>>('/aparelhos/modelos', {
        consulta: { busca: termo, marcaAparelhoId: marcaId, pagina, porPagina: POR_PAGINA },
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <Stack>
      <Group justify="space-between">
        <div>
          <Title order={2}>Aparelhos</Title>
          <Text c="dimmed" size="sm">
            Modelos padrão vêm com o sistema e são atualizados por ele. Cadastre aqui os que
            faltarem.
          </Text>
        </div>
        {pode && (
          <Group>
            <Button variant="default" onClick={() => setEdicao({ tipo: 'marca' })}>
              Nova marca
            </Button>
            <Button onClick={() => setEdicao({ tipo: 'modelo', modelo: null })}>Novo modelo</Button>
          </Group>
        )}
      </Group>
      <Group>
        <TextInput
          leftSection={<IconSearch size={16} />}
          placeholder="Modelo, marca ou apelido"
          value={busca}
          onChange={(e) => {
            setBusca(e.currentTarget.value);
            setPagina(1);
          }}
          w={300}
        />
        <Select
          placeholder="Todas as marcas"
          clearable
          searchable
          data={opcoes(marcas.data, [marcaId])}
          value={marcaId}
          onChange={(v) => {
            setMarcaId(v);
            setPagina(1);
          }}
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
                  <Table.Th>Modelo</Table.Th>
                  <Table.Th>Conector</Table.Th>
                  <Table.Th>Ano</Table.Th>
                  <Table.Th>Apelidos</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {consulta.data?.itens.map((m) => (
                  <Table.Tr key={m.id}>
                    <Table.Td>
                      <Group gap="xs">
                        <Text size="sm">
                          {m.marca.nome} {m.nome}
                        </Text>
                        {!m.padrao && (
                          <Badge size="xs" variant="light">
                            próprio
                          </Badge>
                        )}
                        {!m.ativo && (
                          <Badge size="xs" color="gray">
                            inativo
                          </Badge>
                        )}
                      </Group>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{m.conector?.nome ?? '—'}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{m.ano ?? '—'}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="xs" c="dimmed">
                        {m.apelidos.map((a) => a.apelido).join(', ')}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      {pode && (
                        <Group gap="xs" justify="flex-end" wrap="nowrap">
                          <Button
                            size="compact-xs"
                            variant="subtle"
                            onClick={() => setEdicao({ tipo: 'apelidos', modeloId: m.id })}
                          >
                            Apelidos
                          </Button>
                          {!m.padrao && (
                            <Button
                              size="compact-xs"
                              variant="subtle"
                              onClick={() => setEdicao({ tipo: 'modelo', modelo: m })}
                            >
                              Editar
                            </Button>
                          )}
                        </Group>
                      )}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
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
        opened={edicao !== null}
        onClose={() => setEdicao(null)}
        title={
          edicao?.tipo === 'marca'
            ? 'Nova marca de aparelho'
            : edicao?.tipo === 'apelidos'
              ? 'Apelidos de busca'
              : edicao?.tipo === 'modelo' && edicao.modelo
                ? 'Editar modelo'
                : 'Novo modelo'
        }
      >
        {edicao?.tipo === 'marca' && <FormMarca aoConcluir={() => setEdicao(null)} />}
        {edicao?.tipo === 'modelo' && (
          <FormModelo modelo={edicao.modelo} aoConcluir={() => setEdicao(null)} />
        )}
        {edicao?.tipo === 'apelidos' && <Apelidos modeloId={edicao.modeloId} />}
      </Modal>
    </Stack>
  );
}

function FormMarca({ aoConcluir }: { aoConcluir: () => void }) {
  const [nome, setNome] = useState('');
  const criar = useMutacao(
    (n: string) =>
      api<MarcaAparelhoDto>('/aparelhos/marcas', { metodo: 'POST', corpo: { nome: n } }),
    { invalidar: [['marcas-aparelho']], sucesso: 'Marca cadastrada.', aoConcluir },
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (nome.trim()) criar.mutate(nome);
      }}
    >
      <Stack>
        <TextInput
          label="Nome"
          data-autofocus
          value={nome}
          onChange={(e) => setNome(e.currentTarget.value)}
        />
        <Group justify="flex-end">
          <Button type="submit" loading={criar.isPending}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function FormModelo({
  modelo,
  aoConcluir,
}: {
  modelo: ModeloAparelhoDto | null;
  aoConcluir: () => void;
}) {
  const marcas = useMarcasAparelho();
  const conectores = useConectores();
  const form = useForm({
    initialValues: {
      marcaAparelhoId: modelo?.marca.id ?? null,
      nome: modelo?.nome ?? '',
      conectorId: modelo?.conector?.id ?? null,
      ano: modelo?.ano ?? ('' as number | ''),
      apelidos: [] as string[],
      ativo: modelo?.ativo ?? true,
    },
    validate: {
      marcaAparelhoId: (v) => (v ? null : 'Escolha a marca'),
      nome: (v) => (v.trim() ? null : 'Informe o nome'),
    },
  });
  const salvar = useMutacao(
    (v: typeof form.values) => {
      const ano = v.ano === '' ? null : v.ano;
      return modelo
        ? api(`/aparelhos/modelos/${modelo.id}`, {
            metodo: 'PATCH',
            corpo: { nome: v.nome, conectorId: v.conectorId, ano, ativo: v.ativo },
          })
        : api('/aparelhos/modelos', {
            metodo: 'POST',
            corpo: {
              marcaAparelhoId: v.marcaAparelhoId,
              nome: v.nome,
              conectorId: v.conectorId,
              ano,
              apelidos: v.apelidos,
            },
          });
    },
    { invalidar: INVALIDAR, sucesso: 'Modelo salvo.', aoConcluir },
  );
  return (
    <form onSubmit={form.onSubmit((v) => salvar.mutate(v))}>
      <Stack>
        <Select
          label="Marca"
          searchable
          disabled={!!modelo}
          data={opcoes(marcas.data, [form.values.marcaAparelhoId])}
          {...form.getInputProps('marcaAparelhoId')}
        />
        <TextInput
          label="Modelo"
          placeholder="Ex.: Galaxy A16 5G"
          {...form.getInputProps('nome')}
        />
        <SimpleGrid cols={2}>
          <Select
            label="Conector"
            clearable
            data={opcoes(conectores.data)}
            {...form.getInputProps('conectorId')}
          />
          <NumberInput label="Ano" min={2000} max={2100} {...form.getInputProps('ano')} />
        </SimpleGrid>
        {!modelo && (
          <TagsInput
            label="Apelidos de busca"
            description="Como os clientes chamam o modelo (tecle Enter entre eles)"
            {...form.getInputProps('apelidos')}
          />
        )}
        {modelo && <Switch label="Ativo" {...form.getInputProps('ativo', { type: 'checkbox' })} />}
        <Group justify="flex-end">
          <Button type="submit" loading={salvar.isPending}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function Apelidos({ modeloId }: { modeloId: string }) {
  const [novo, setNovo] = useState('');
  const modelo = useQuery({
    queryKey: ['modelo', modeloId],
    queryFn: () => api<ModeloAparelhoDto>(`/aparelhos/modelos/${modeloId}`),
  });
  const invalidar = [...INVALIDAR, ['modelo', modeloId]];
  const adicionar = useMutacao(
    (apelido: string) =>
      api(`/aparelhos/modelos/${modeloId}/apelidos`, { metodo: 'POST', corpo: { apelido } }),
    { invalidar, aoConcluir: () => setNovo('') },
  );
  const remover = useMutacao(
    (id: string) => api(`/aparelhos/modelos/${modeloId}/apelidos/${id}`, { metodo: 'DELETE' }),
    { invalidar },
  );
  if (!modelo.data) return null;
  return (
    <Stack>
      <Text fw={500}>
        {modelo.data.marca.nome} {modelo.data.nome}
      </Text>
      <Group gap={6}>
        {modelo.data.apelidos.map((a) => (
          <Badge
            key={a.id}
            variant={a.padrao ? 'light' : 'filled'}
            style={{ textTransform: 'none' }}
            rightSection={
              a.padrao ? undefined : (
                <ActionIcon
                  size="xs"
                  variant="transparent"
                  c="white"
                  aria-label={`Remover ${a.apelido}`}
                  onClick={() => remover.mutate(a.id)}
                >
                  <IconX size={12} />
                </ActionIcon>
              )
            }
          >
            {a.apelido}
          </Badge>
        ))}
      </Group>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (novo.trim()) adicionar.mutate(novo);
        }}
      >
        <Group gap="xs">
          <TextInput
            placeholder="Novo apelido (ex.: 13 PM)"
            aria-label="Novo apelido"
            value={novo}
            onChange={(e) => setNovo(e.currentTarget.value)}
            style={{ flex: 1 }}
          />
          <Button type="submit" variant="light" loading={adicionar.isPending}>
            Adicionar
          </Button>
        </Group>
      </form>
      <Text size="xs" c="dimmed">
        Apelidos claros vêm do catálogo padrão; os escuros são da loja e podem ser removidos.
      </Text>
    </Stack>
  );
}
