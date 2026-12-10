import type { CategoriaDto, TipoDto } from '@loja/shared';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Loader,
  Modal,
  Paper,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconPlus } from '@tabler/icons-react';
import { useState } from 'react';
import { useCategorias } from '../api/cadastros';
import { api, mensagemDeErro } from '../api/cliente';
import { useMutacao } from '../componentes/avisos';
import { usePode } from '../sessao/sessao';

type Edicao =
  | { tipo: 'nova-categoria' }
  | { tipo: 'categoria'; categoria: CategoriaDto }
  | { tipo: 'tipo'; item: TipoDto };

const INVALIDAR = [['categorias'], ['catalogo'], ['produtos']];

export function Categorias() {
  const pode = usePode('cadastros.gerenciar');
  const categorias = useCategorias();
  const [edicao, setEdicao] = useState<Edicao | null>(null);

  if (categorias.isPending) return <Loader />;
  if (categorias.isError) return <Alert color="red">{mensagemDeErro(categorias.error)}</Alert>;

  return (
    <Stack>
      <Group justify="space-between">
        <div>
          <Title order={2}>Categorias e tipos</Title>
          <Text c="dimmed" size="sm">
            A categoria define se o produto exige aparelho compatível e se usa cor; os tipos seguem
            a categoria.
          </Text>
        </div>
        {pode && (
          <Button
            leftSection={<IconPlus size={16} />}
            onClick={() => setEdicao({ tipo: 'nova-categoria' })}
          >
            Nova categoria
          </Button>
        )}
      </Group>
      <SimpleGrid cols={{ base: 1, md: 2, xl: 3 }}>
        {categorias.data.map((c) => (
          <Paper key={c.id} withBorder p="md" opacity={c.ativo ? 1 : 0.6}>
            <Stack gap="xs">
              <Group justify="space-between" wrap="nowrap">
                <Group gap="xs">
                  <Text fw={600}>{c.nome}</Text>
                  {!c.ativo && <Badge color="gray">inativa</Badge>}
                </Group>
                {pode && (
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    onClick={() => setEdicao({ tipo: 'categoria', categoria: c })}
                  >
                    Editar
                  </Button>
                )}
              </Group>
              <Group gap={6}>
                {c.exigeCompatibilidade && <Badge variant="light">exige aparelho</Badge>}
                {c.usaCor && (
                  <Badge variant="light" color="grape">
                    usa cor
                  </Badge>
                )}
              </Group>
              <Group gap={6}>
                {c.tipos.map((t) =>
                  pode ? (
                    <Badge
                      key={t.id}
                      variant="outline"
                      color={t.ativo ? 'blue' : 'gray'}
                      style={{ cursor: 'pointer', textTransform: 'none' }}
                      onClick={() => setEdicao({ tipo: 'tipo', item: t })}
                    >
                      {t.nome}
                      {t.ativo ? '' : ' (inativo)'}
                    </Badge>
                  ) : (
                    <Badge key={t.id} variant="outline" style={{ textTransform: 'none' }}>
                      {t.nome}
                    </Badge>
                  ),
                )}
              </Group>
              {pode && <NovoTipo categoriaId={c.id} />}
            </Stack>
          </Paper>
        ))}
      </SimpleGrid>
      <Modal
        opened={edicao !== null}
        onClose={() => setEdicao(null)}
        title={
          edicao?.tipo === 'nova-categoria'
            ? 'Nova categoria'
            : edicao?.tipo === 'tipo'
              ? 'Editar tipo'
              : 'Editar categoria'
        }
      >
        {edicao && <FormCategoria edicao={edicao} aoConcluir={() => setEdicao(null)} />}
      </Modal>
    </Stack>
  );
}

function NovoTipo({ categoriaId }: { categoriaId: string }) {
  const [nome, setNome] = useState('');
  const criar = useMutacao(
    (n: string) =>
      api<CategoriaDto>(`/categorias/${categoriaId}/tipos`, { metodo: 'POST', corpo: { nome: n } }),
    { invalidar: INVALIDAR, aoConcluir: () => setNome('') },
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (nome.trim()) criar.mutate(nome);
      }}
    >
      <Group gap="xs">
        <TextInput
          size="xs"
          placeholder="Novo tipo"
          aria-label="Novo tipo"
          value={nome}
          onChange={(e) => setNome(e.currentTarget.value)}
          style={{ flex: 1 }}
        />
        <Button size="xs" variant="light" type="submit" loading={criar.isPending}>
          Adicionar
        </Button>
      </Group>
    </form>
  );
}

function FormCategoria({ edicao, aoConcluir }: { edicao: Edicao; aoConcluir: () => void }) {
  const atual =
    edicao.tipo === 'categoria' ? edicao.categoria : edicao.tipo === 'tipo' ? edicao.item : null;
  const ehCategoria = edicao.tipo !== 'tipo';
  const form = useForm({
    initialValues: {
      nome: atual?.nome ?? '',
      ativo: atual?.ativo ?? true,
      exigeCompatibilidade: edicao.tipo === 'categoria' && edicao.categoria.exigeCompatibilidade,
      usaCor: edicao.tipo === 'categoria' ? edicao.categoria.usaCor : true,
    },
    validate: { nome: (v) => (v.trim() ? null : 'Informe o nome') },
  });
  const salvar = useMutacao(
    (v: typeof form.values) => {
      if (!atual) {
        const { nome, exigeCompatibilidade, usaCor } = v;
        return api('/categorias', {
          metodo: 'POST',
          corpo: { nome, exigeCompatibilidade, usaCor },
        });
      }
      const corpo = ehCategoria ? v : { nome: v.nome, ativo: v.ativo };
      return api(`/categorias/${atual.id}`, { metodo: 'PATCH', corpo });
    },
    { invalidar: INVALIDAR, sucesso: 'Salvo.', aoConcluir },
  );
  return (
    <form onSubmit={form.onSubmit((v) => salvar.mutate(v))}>
      <Stack>
        <TextInput label="Nome" data-autofocus {...form.getInputProps('nome')} />
        {ehCategoria && (
          <>
            <Checkbox
              label="Exige aparelho compatível (modelo ou conector) em cada variação"
              {...form.getInputProps('exigeCompatibilidade', { type: 'checkbox' })}
            />
            <Checkbox
              label="Usa cor (cada variação tem uma cor)"
              {...form.getInputProps('usaCor', { type: 'checkbox' })}
            />
          </>
        )}
        {atual && <Switch label="Ativo" {...form.getInputProps('ativo', { type: 'checkbox' })} />}
        <Group justify="flex-end">
          <Button type="submit" loading={salvar.isPending}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
