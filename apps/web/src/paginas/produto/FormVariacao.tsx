import {
  type CompatibilidadeEntrada,
  type ItemCatalogoDto,
  type ProdutoDto,
  type VariacaoDto,
} from '@loja/shared';
import {
  Button,
  Group,
  MultiSelect,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  TagsInput,
  TextInput,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { api } from '../../api/cliente';
import { opcoes, useConectores, useCores } from '../../api/cadastros';
import { useMutacao } from '../../componentes/avisos';
import { precoDoTexto, textoPreco, validarPreco } from '../../componentes/preco';
import { type ModeloEscolhido, SeletorModelos } from '../../componentes/SeletorModelos';

interface Props {
  produto: ProdutoDto;
  variacao: VariacaoDto;
  aoConcluir: () => void;
}

/** Edita um SKU: identificação, cor, preço, aparelhos compatíveis e códigos de barras. */
export function FormVariacao({ produto, variacao, aoConcluir }: Props) {
  const cores = useCores();
  const conectores = useConectores();
  const form = useForm({
    initialValues: {
      sku: variacao.sku,
      corId: variacao.cor?.id ?? null,
      complemento: variacao.complemento ?? '',
      preco: textoPreco(variacao.precoProprio),
      modelos: variacao.compatibilidades.flatMap((c): ModeloEscolhido[] =>
        c.modelo ? [{ id: c.modelo.id, nome: c.modelo.nome, marca: c.marca!.nome }] : [],
      ),
      conectorIds: variacao.compatibilidades.flatMap((c) => (c.conector ? [c.conector.id] : [])),
      codigos: variacao.codigosBarras.map((c) => c.codigo),
      ativo: variacao.ativo,
    },
    validate: {
      sku: (v) => (v.trim() ? null : 'Informe o SKU'),
      preco: (v) => validarPreco(v, true),
    },
  });

  const salvar = useMutacao(
    (v: typeof form.values) => {
      const compatibilidades: CompatibilidadeEntrada[] = [
        ...v.modelos.map((m) => ({ modeloAparelhoId: m.id })),
        ...v.conectorIds.map((id) => ({ conectorId: id })),
      ];
      return api<ItemCatalogoDto>(`/variacoes/${variacao.id}`, {
        metodo: 'PATCH',
        corpo: {
          sku: v.sku,
          corId: produto.categoria.usaCor ? v.corId : null,
          complemento: v.complemento,
          precoVenda: precoDoTexto(v.preco),
          ativo: v.ativo,
          compatibilidades,
          codigosBarras: v.codigos,
        },
      });
    },
    {
      invalidar: [['produto', produto.id], ['produtos'], ['catalogo']],
      sucesso: 'Variação salva.',
      aoConcluir,
    },
  );
  const gerarInterno = useMutacao(
    () => api<ItemCatalogoDto>(`/variacoes/${variacao.id}/codigo-interno`, { metodo: 'POST' }),
    {
      invalidar: [['produto', produto.id], ['catalogo']],
      // Junta o código gerado à lista em edição, sem perder o que ainda não foi salvo.
      aoConcluir: (v) => {
        const atuais = form.getValues().codigos;
        const novos = v.codigosBarras.map((c) => c.codigo).filter((c) => !atuais.includes(c));
        form.setFieldValue('codigos', [...atuais, ...novos]);
      },
    },
  );

  return (
    <form onSubmit={form.onSubmit((v) => salvar.mutate(v))}>
      <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput
            label="SKU"
            styles={{ input: { fontFamily: 'monospace' } }}
            {...form.getInputProps('sku')}
            onChange={(e) => form.setFieldValue('sku', e.currentTarget.value.toUpperCase())}
          />
          <TextInput
            label="Preço próprio"
            description={`Vazio: segue o preço do produto (R$ ${textoPreco(produto.precoVenda)})`}
            leftSection="R$"
            {...form.getInputProps('preco')}
          />
          {produto.categoria.usaCor && (
            <Select
              label="Cor"
              searchable
              data={opcoes(cores.data, [form.values.corId])}
              {...form.getInputProps('corId')}
            />
          )}
          <TextInput label="Complemento" {...form.getInputProps('complemento')} />
        </SimpleGrid>
        <SeletorModelos
          value={form.values.modelos}
          onChange={(m) => form.setFieldValue('modelos', m)}
        />
        <MultiSelect
          label="Conectores"
          data={opcoes(conectores.data)}
          clearable
          {...form.getInputProps('conectorIds')}
        />
        <TagsInput
          label="Códigos de barras"
          description="Digite ou leia com o leitor e tecle Enter"
          splitChars={[',', ' ']}
          clearable
          {...form.getInputProps('codigos')}
        />
        <Group justify="space-between">
          <Switch label="Ativa" {...form.getInputProps('ativo', { type: 'checkbox' })} />
          <Group>
            <Button
              variant="default"
              loading={gerarInterno.isPending}
              onClick={() => gerarInterno.mutate(undefined)}
            >
              Gerar código interno
            </Button>
            <Button type="submit" loading={salvar.isPending}>
              Salvar
            </Button>
          </Group>
        </Group>
      </Stack>
    </form>
  );
}
