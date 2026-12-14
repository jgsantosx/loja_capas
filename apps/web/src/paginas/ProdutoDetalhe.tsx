import { formatarPreco, type ProdutoDto, type VariacaoDto } from '@loja/shared';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  Paper,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconEdit, IconPlus, IconTag } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, mensagemDeErro } from '../api/cliente';
import { useMandarParaEtiquetas } from '../api/etiquetas';
import { avisarErro, useMutacao } from '../componentes/avisos';
import { PainelEstoque } from '../componentes/PainelEstoque';
import { usePode, useSessaoAtiva } from '../sessao/sessao';
import { textoCompatibilidades } from './Catalogo';
import {
  CamposProduto,
  corpoProduto,
  validacaoProduto,
  type ValoresProduto,
  valoresProduto,
} from './produto/CamposProduto';
import { FormVariacao } from './produto/FormVariacao';
import {
  erroNasLinhas,
  GeradorGrade,
  type LinhaGrade,
  paraVariacoes,
  type VariacaoEnvio,
} from './produto/GeradorGrade';

export function ProdutoDetalhe() {
  const { id } = useParams<{ id: string }>();
  const pode = usePode('cadastros.gerenciar');
  const podeEtiquetas = usePode('etiquetas.imprimir');
  const temLoja = useSessaoAtiva().lojaAtiva !== null;
  const mandarParaEtiquetas = useMandarParaEtiquetas();
  const [editando, setEditando] = useState(false);
  const [adicionando, setAdicionando] = useState(false);
  const [variacao, setVariacao] = useState<VariacaoDto | null>(null);
  const [estoqueDe, setEstoqueDe] = useState<VariacaoDto | null>(null);
  const consulta = useQuery({
    queryKey: ['produto', id],
    queryFn: () => api<ProdutoDto>(`/produtos/${id}`),
  });
  const alternarAtivo = useMutacao(
    (ativo: boolean) => api<ProdutoDto>(`/produtos/${id}`, { metodo: 'PATCH', corpo: { ativo } }),
    { invalidar: [['produto', id], ['produtos'], ['catalogo']], sucesso: 'Produto atualizado.' },
  );

  if (consulta.isPending) return <Loader />;
  if (consulta.isError) return <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>;
  const p = consulta.data;

  return (
    <Stack>
      <Anchor component={Link} to="/produtos" size="sm">
        ← Produtos
      </Anchor>
      <Group justify="space-between" align="flex-start">
        <div>
          <Group gap="xs">
            <Title order={2}>{p.nome}</Title>
            {!p.ativo && <Badge color="gray">inativo</Badge>}
          </Group>
          <Text c="dimmed">
            {[p.categoria.nome, p.tipo?.nome, p.marca?.nome, p.material?.nome]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </div>
        <Group>
          {podeEtiquetas && temLoja && p.ativo && (
            <Button
              variant="light"
              leftSection={<IconTag size={16} />}
              onClick={() =>
                mandarParaEtiquetas(
                  p.variacoes
                    .filter((v) => v.ativo)
                    .map((v) => ({ variacaoId: v.id, quantidade: 1 })),
                )
              }
            >
              Etiquetas
            </Button>
          )}
          {pode && (
            <>
              <Button
                variant="default"
                loading={alternarAtivo.isPending}
                onClick={() => alternarAtivo.mutate(!p.ativo)}
              >
                {p.ativo ? 'Inativar' : 'Reativar'}
              </Button>
              <Button leftSection={<IconEdit size={16} />} onClick={() => setEditando(true)}>
                Editar
              </Button>
            </>
          )}
        </Group>
      </Group>

      <Paper withBorder p="md">
        <Group gap="xl" align="flex-start">
          <Info rotulo="Preço padrão" valor={formatarPreco(p.precoVenda)} />
          <Info
            rotulo="Fornecedores"
            valor={
              p.fornecedores.length
                ? p.fornecedores
                    .map((f) => `${f.fornecedor.nome}${f.principal ? ' (principal)' : ''}`)
                    .join(', ')
                : '—'
            }
          />
          {p.ncm && <Info rotulo="NCM" valor={p.ncm} />}
          {p.descricao && <Info rotulo="Descrição" valor={p.descricao} />}
        </Group>
      </Paper>

      <Paper withBorder p="md">
        <Stack>
          <Group justify="space-between">
            <Title order={4}>Variações ({p.variacoes.length})</Title>
            {pode && (
              <Button
                variant="light"
                leftSection={<IconPlus size={16} />}
                onClick={() => setAdicionando(true)}
              >
                Adicionar variações
              </Button>
            )}
          </Group>
          <Table.ScrollContainer minWidth={840}>
            <Table highlightOnHover verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>SKU</Table.Th>
                  <Table.Th>Cor</Table.Th>
                  <Table.Th>Compatível com</Table.Th>
                  <Table.Th>Códigos de barras</Table.Th>
                  <Table.Th ta="right">Preço</Table.Th>
                  <Table.Th ta="right">Estoque</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {p.variacoes.map((v) => (
                  <Table.Tr key={v.id} c={v.ativo ? undefined : 'dimmed'}>
                    <Table.Td>
                      <Text ff="monospace" size="sm">
                        {v.sku}
                      </Text>
                      {!v.ativo && (
                        <Badge color="gray" size="xs">
                          inativa
                        </Badge>
                      )}
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">
                        {[v.cor?.nome, v.complemento].filter(Boolean).join(' · ') || '—'}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{textoCompatibilidades(v.compatibilidades, 4) || '—'}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="xs" ff="monospace">
                        {v.codigosBarras.map((c) => c.codigo).join(', ') || '—'}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right">
                      <Text size="sm">{formatarPreco(v.precoVenda)}</Text>
                      {v.precoProprio === null && (
                        <Text size="xs" c="dimmed">
                          padrão
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td ta="right">
                      <Button
                        size="compact-sm"
                        variant="subtle"
                        color={v.estoque && v.estoque.quantidade <= 0 ? 'red' : undefined}
                        onClick={() => setEstoqueDe(v)}
                        aria-label={`Estoque de ${v.sku}`}
                      >
                        {v.estoque ? v.estoque.quantidade : 'ver'}
                      </Button>
                    </Table.Td>
                    <Table.Td>
                      {pode && (
                        <Button size="compact-xs" variant="subtle" onClick={() => setVariacao(v)}>
                          Editar
                        </Button>
                      )}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          {p.variacoes.length === 0 && (
            <Text c="dimmed" ta="center">
              Nenhuma variação. Use &quot;Adicionar variações&quot;.
            </Text>
          )}
        </Stack>
      </Paper>

      <Modal opened={editando} onClose={() => setEditando(false)} title="Editar produto" size="xl">
        {editando && <EditarProduto produto={p} aoConcluir={() => setEditando(false)} />}
      </Modal>
      <Modal
        opened={adicionando}
        onClose={() => setAdicionando(false)}
        title="Adicionar variações"
        size="90rem"
      >
        {adicionando && <AdicionarVariacoes produto={p} aoConcluir={() => setAdicionando(false)} />}
      </Modal>
      <Modal
        opened={estoqueDe !== null}
        onClose={() => setEstoqueDe(null)}
        title={`Estoque — ${estoqueDe?.sku ?? ''}`}
        size="xl"
      >
        {estoqueDe && <PainelEstoque variacaoId={estoqueDe.id} />}
      </Modal>
      <Modal
        opened={variacao !== null}
        onClose={() => setVariacao(null)}
        title={`Variação ${variacao?.sku ?? ''}`}
        size="lg"
      >
        {variacao && (
          <FormVariacao produto={p} variacao={variacao} aoConcluir={() => setVariacao(null)} />
        )}
      </Modal>
    </Stack>
  );
}

function Info({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {rotulo}
      </Text>
      <Text size="sm">{valor}</Text>
    </div>
  );
}

function EditarProduto({ produto, aoConcluir }: { produto: ProdutoDto; aoConcluir: () => void }) {
  const form = useForm<ValoresProduto>({
    initialValues: valoresProduto(produto),
    validate: validacaoProduto,
  });
  const salvar = useMutacao(
    (v: ValoresProduto) =>
      api<ProdutoDto>(`/produtos/${produto.id}`, {
        metodo: 'PATCH',
        corpo: corpoProduto(v, produto),
      }),
    {
      invalidar: [['produto', produto.id], ['produtos'], ['catalogo']],
      sucesso: 'Produto salvo.',
      aoConcluir,
    },
  );
  return (
    <form onSubmit={form.onSubmit((v) => salvar.mutate(v))}>
      <Stack>
        <CamposProduto form={form} />
        <Group justify="flex-end">
          <Button type="submit" loading={salvar.isPending}>
            Salvar
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function AdicionarVariacoes({
  produto,
  aoConcluir,
}: {
  produto: ProdutoDto;
  aoConcluir: () => void;
}) {
  const [linhas, setLinhas] = useState<LinhaGrade[]>([]);
  const salvar = useMutacao(
    (variacoes: VariacaoEnvio[]) =>
      api<ProdutoDto>(`/produtos/${produto.id}/variacoes`, {
        metodo: 'POST',
        corpo: { variacoes },
      }),
    {
      invalidar: [['produto', produto.id], ['produtos'], ['catalogo']],
      sucesso: 'Variações adicionadas.',
      aoConcluir,
    },
  );
  return (
    <Stack>
      <GeradorGrade
        regras={produto.categoria}
        nomeProduto={produto.nome}
        precoProduto={formatarPreco(produto.precoVenda).replace(/R\$\s?/, '')}
        linhas={linhas}
        aoMudar={setLinhas}
      />
      <Group justify="flex-end">
        <Button
          disabled={linhas.length === 0}
          loading={salvar.isPending}
          onClick={() => {
            const erro = erroNasLinhas(linhas);
            if (erro) return avisarErro(new Error(erro));
            salvar.mutate(paraVariacoes(linhas));
          }}
        >
          Salvar {linhas.length > 0 ? `${linhas.length} variações` : ''}
        </Button>
      </Group>
    </Stack>
  );
}
