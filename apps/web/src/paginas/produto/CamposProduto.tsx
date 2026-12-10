import {
  type CriarProduto,
  type criarProdutoSchema,
  lerPreco,
  type ProdutoDto,
} from '@loja/shared';
import { Grid, MultiSelect, Select, Textarea, TextInput } from '@mantine/core';
import type { UseFormReturnType } from '@mantine/form';
import type { z } from 'zod';
import { opcoes, useCategorias, useFornecedoresOpcoes, useLista } from '../../api/cadastros';
import { textoPreco, validarPreco } from '../../componentes/preco';

export interface ValoresProduto {
  nome: string;
  categoriaId: string | null;
  tipoId: string | null;
  marcaId: string | null;
  materialId: string | null;
  preco: string;
  ncm: string;
  descricao: string;
  fornecedorPrincipalId: string | null;
  codigoFornecedor: string;
  outrosFornecedores: string[];
}

export function valoresProduto(p?: ProdutoDto): ValoresProduto {
  const principal = p?.fornecedores.find((f) => f.principal);
  return {
    nome: p?.nome ?? '',
    categoriaId: p?.categoria.id ?? null,
    tipoId: p?.tipo?.id ?? null,
    marcaId: p?.marca?.id ?? null,
    materialId: p?.material?.id ?? null,
    preco: textoPreco(p?.precoVenda),
    ncm: p?.ncm ?? '',
    descricao: p?.descricao ?? '',
    fornecedorPrincipalId: principal?.fornecedor.id ?? null,
    codigoFornecedor: principal?.codigoFornecedor ?? '',
    outrosFornecedores: (p?.fornecedores ?? [])
      .filter((f) => !f.principal)
      .map((f) => f.fornecedor.id),
  };
}

export const validacaoProduto = {
  nome: (v: string) => (v.trim().length >= 2 ? null : 'Informe o nome (mínimo 2 letras)'),
  categoriaId: (v: string | null) => (v ? null : 'Escolha a categoria'),
  preco: (v: string) => validarPreco(v),
  ncm: (v: string) =>
    v.trim() === '' || /^\d{8}$/.test(v.replace(/\D/g, '')) ? null : 'O NCM tem 8 dígitos',
};

type CorpoProduto = Omit<z.input<typeof criarProdutoSchema>, 'variacoes'>;

/** Valores do formulário → corpo da API. Mantém o código do fornecedor dos não principais. */
export function corpoProduto(v: ValoresProduto, anterior?: ProdutoDto): CorpoProduto {
  const codigos = new Map(anterior?.fornecedores.map((f) => [f.fornecedor.id, f.codigoFornecedor]));
  const fornecedores: CriarProduto['fornecedores'] = [
    ...(v.fornecedorPrincipalId
      ? [
          {
            fornecedorId: v.fornecedorPrincipalId,
            principal: true,
            codigoFornecedor: v.codigoFornecedor.trim() || null,
          },
        ]
      : []),
    ...v.outrosFornecedores
      .filter((id) => id !== v.fornecedorPrincipalId)
      .map((id) => ({
        fornecedorId: id,
        principal: false,
        codigoFornecedor: codigos.get(id) ?? null,
      })),
  ];
  return {
    nome: v.nome,
    categoriaId: v.categoriaId!,
    tipoId: v.tipoId,
    marcaId: v.marcaId,
    materialId: v.materialId,
    precoVenda: lerPreco(v.preco)!,
    ncm: v.ncm,
    descricao: v.descricao,
    fornecedores,
  };
}

export function CamposProduto({ form }: { form: UseFormReturnType<ValoresProduto> }) {
  const categorias = useCategorias();
  const marcas = useLista('marcas');
  const materiais = useLista('materiais');
  const fornecedores = useFornecedoresOpcoes();
  const v = form.getValues();
  const categoria = categorias.data?.find((c) => c.id === v.categoriaId);
  const opcoesFornecedores = (fornecedores.data?.itens ?? []).map((f) => ({
    value: f.id,
    label: f.nomeFantasia ?? f.razaoSocial,
  }));

  return (
    <Grid>
      <Grid.Col span={{ base: 12, md: 8 }}>
        <TextInput
          label="Nome"
          placeholder="Ex.: Capinha Anti Impacto"
          withAsterisk
          key={form.key('nome')}
          {...form.getInputProps('nome')}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 4 }}>
        <TextInput
          label="Preço de venda"
          description="Padrão para as variações"
          leftSection="R$"
          inputMode="decimal"
          withAsterisk
          key={form.key('preco')}
          {...form.getInputProps('preco')}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, sm: 6, md: 3 }}>
        <Select
          label="Categoria"
          withAsterisk
          data={opcoes(categorias.data, [v.categoriaId])}
          key={form.key('categoriaId')}
          {...form.getInputProps('categoriaId')}
          onChange={(id) => {
            form.setFieldValue('categoriaId', id);
            form.setFieldValue('tipoId', null);
          }}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, sm: 6, md: 3 }}>
        <Select
          label="Tipo"
          clearable
          disabled={!categoria || categoria.tipos.length === 0}
          data={opcoes(categoria?.tipos, [v.tipoId])}
          key={form.key('tipoId')}
          {...form.getInputProps('tipoId')}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, sm: 6, md: 3 }}>
        <Select
          label="Marca do acessório"
          clearable
          searchable
          data={opcoes(marcas.data, [v.marcaId])}
          key={form.key('marcaId')}
          {...form.getInputProps('marcaId')}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, sm: 6, md: 3 }}>
        <Select
          label="Material"
          clearable
          searchable
          data={opcoes(materiais.data, [v.materialId])}
          key={form.key('materialId')}
          {...form.getInputProps('materialId')}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, sm: 6, md: 4 }}>
        <Select
          label="Fornecedor principal"
          clearable
          searchable
          data={opcoesFornecedores}
          key={form.key('fornecedorPrincipalId')}
          {...form.getInputProps('fornecedorPrincipalId')}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, sm: 6, md: 3 }}>
        <TextInput
          label="Código no fornecedor"
          disabled={!v.fornecedorPrincipalId}
          key={form.key('codigoFornecedor')}
          {...form.getInputProps('codigoFornecedor')}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 5 }}>
        <MultiSelect
          label="Outros fornecedores"
          searchable
          clearable
          data={opcoesFornecedores.filter((o) => o.value !== v.fornecedorPrincipalId)}
          key={form.key('outrosFornecedores')}
          {...form.getInputProps('outrosFornecedores')}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 3 }}>
        <TextInput
          label="NCM (fiscal)"
          placeholder="Opcional"
          key={form.key('ncm')}
          {...form.getInputProps('ncm')}
        />
      </Grid.Col>
      <Grid.Col span={{ base: 12, md: 9 }}>
        <Textarea
          label="Descrição"
          autosize
          minRows={1}
          key={form.key('descricao')}
          {...form.getInputProps('descricao')}
        />
      </Grid.Col>
    </Grid>
  );
}
