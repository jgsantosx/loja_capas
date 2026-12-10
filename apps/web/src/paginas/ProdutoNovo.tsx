import type { ProdutoDto } from '@loja/shared';
import { Alert, Button, Group, Paper, Stack, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useCategorias } from '../api/cadastros';
import { api } from '../api/cliente';
import { avisarErro, useMutacao } from '../componentes/avisos';
import { usePode } from '../sessao/sessao';
import {
  CamposProduto,
  corpoProduto,
  validacaoProduto,
  type ValoresProduto,
  valoresProduto,
} from './produto/CamposProduto';
import {
  erroNasLinhas,
  GeradorGrade,
  type LinhaGrade,
  paraVariacoes,
  type VariacaoEnvio,
} from './produto/GeradorGrade';

export function ProdutoNovo() {
  const navegar = useNavigate();
  const pode = usePode('cadastros.gerenciar');
  const categorias = useCategorias();
  const form = useForm<ValoresProduto>({
    initialValues: valoresProduto(),
    validate: validacaoProduto,
  });
  const [linhas, setLinhas] = useState<LinhaGrade[]>([]);
  const categoria = categorias.data?.find((c) => c.id === form.values.categoriaId) ?? null;

  const criar = useMutacao(
    (corpo: ReturnType<typeof corpoProduto> & { variacoes: VariacaoEnvio[] }) =>
      api<ProdutoDto>('/produtos', { metodo: 'POST', corpo }),
    {
      invalidar: [['produtos'], ['catalogo']],
      sucesso: 'Produto cadastrado.',
      aoConcluir: (p) => navegar(`/produtos/${p.id}`),
    },
  );

  if (!pode) return <Alert color="yellow">Você não tem permissão para cadastrar produtos.</Alert>;

  return (
    <form
      onSubmit={form.onSubmit((v) => {
        const erro = erroNasLinhas(linhas);
        if (erro) return avisarErro(new Error(erro));
        criar.mutate({ ...corpoProduto(v), variacoes: paraVariacoes(linhas) });
      })}
    >
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Novo produto</Title>
          <Group>
            <Button variant="default" component={Link} to="/produtos">
              Cancelar
            </Button>
            <Button type="submit" loading={criar.isPending}>
              Salvar produto
            </Button>
          </Group>
        </Group>
        <Paper withBorder p="md">
          <CamposProduto form={form} />
        </Paper>
        <Paper withBorder p="md">
          <Stack>
            <Title order={4}>Variações (SKUs)</Title>
            <GeradorGrade
              regras={categoria}
              nomeProduto={form.values.nome}
              precoProduto={form.values.preco}
              linhas={linhas}
              aoMudar={setLinhas}
            />
            {categoria && linhas.length === 0 && (
              <Alert color="blue" variant="light">
                Sem variações o produto não pode ser vendido. Você pode adicioná-las agora ou
                depois.
              </Alert>
            )}
          </Stack>
        </Paper>
      </Stack>
    </form>
  );
}
