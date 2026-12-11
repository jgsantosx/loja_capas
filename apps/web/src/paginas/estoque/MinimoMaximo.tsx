import { type ItemCatalogoDto, LIMITE_EDICAO_EM_MASSA, type Pagina } from '@loja/shared';
import {
  Alert,
  Button,
  Checkbox,
  Group,
  Loader,
  NumberInput,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useDebouncedCallback } from '@mantine/hooks';
import { IconSearch } from '@tabler/icons-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { opcoes, useCategorias } from '../../api/cadastros';
import { api, mensagemDeErro } from '../../api/cliente';
import { CONSULTAS_ESTOQUE, descricaoItem } from '../../api/estoque';
import { limiteDoCampo, salvarMinimoMaximo } from '../../api/reposicao';
import { avisarErro, avisarSucesso } from '../../componentes/avisos';
import { ExigeLoja } from '../../componentes/ExigeLoja';
import { Paginacao } from '../../componentes/Paginacao';
import { SeletorModelo } from '../../componentes/SeletorModelos';
import { useSessaoAtiva } from '../../sessao/sessao';

const POR_PAGINA = 50;

type Valor = number | string;
interface Limites {
  minimo: Valor;
  maximo: Valor;
}

const doItem = (item: ItemCatalogoDto): Limites => ({
  minimo: item.estoque?.minimo ?? '',
  maximo: item.estoque?.maximo ?? '',
});

/** Mensagem de erro dos dois campos, ou null. */
function problema(l: Limites): string | null {
  const minimo = limiteDoCampo(l.minimo);
  const maximo = limiteDoCampo(l.maximo);
  if (maximo !== null && maximo < (minimo ?? 0)) return 'Máximo menor que o mínimo';
  return null;
}

export function MinimoMaximo() {
  return (
    <Stack>
      <div>
        <Title order={2}>Mínimo e máximo</Title>
        <Text size="sm" c="dimmed">
          Para esta loja: com o saldo no <b>mínimo</b>, o item aparece como estoque baixo na
          Reposição; a compra sugerida completa até o <b>máximo</b>. Máximo 0 = a loja não trabalha
          com o item.
        </Text>
      </div>
      <ExigeLoja>
        <Edicao />
      </ExigeLoja>
    </Stack>
  );
}

function Edicao() {
  const sessao = useSessaoAtiva();
  const cliente = useQueryClient();
  const categorias = useCategorias();
  const [pagina, setPagina] = useState(1);
  const [busca, setBusca] = useState('');
  const [categoria, setCategoria] = useState<string | null>(null);
  const [modelo, setModelo] = useState<string | null>(null);
  const [estoque, setEstoque] = useState<string | null>(null);
  /** Alterações ainda não salvas, por SKU (valem em todas as páginas da lista). */
  const [alterados, setAlterados] = useState<Map<string, Limites>>(new Map());
  const [originais, setOriginais] = useState<Map<string, Limites>>(new Map());
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [emMassa, setEmMassa] = useState<Limites>({ minimo: '', maximo: '' });
  const [salvando, setSalvando] = useState(false);
  const alterarBusca = useDebouncedCallback((v: string) => {
    setBusca(v);
    setPagina(1);
  }, 300);
  const filtrar =
    <T,>(fn: (v: T) => void) =>
    (v: T) => {
      fn(v);
      setPagina(1);
    };

  const consulta = useQuery({
    queryKey: [
      'catalogo',
      'limites',
      sessao.lojaAtiva?.id,
      pagina,
      busca,
      categoria,
      modelo,
      estoque,
    ],
    queryFn: () =>
      api<Pagina<ItemCatalogoDto>>('/variacoes', {
        consulta: {
          pagina,
          porPagina: POR_PAGINA,
          ativo: true,
          busca,
          categoriaId: categoria,
          modeloAparelhoId: modelo,
          estoque,
        },
      }),
    placeholderData: keepPreviousData,
  });
  const itens = consulta.data?.itens ?? [];

  const valor = (item: ItemCatalogoDto) => alterados.get(item.id) ?? doItem(item);
  const alterar = (item: ItemCatalogoDto, novo: Partial<Limites>) => {
    const original = originais.get(item.id) ?? doItem(item);
    const proximo = { ...valor(item), ...novo };
    setOriginais((m) => new Map(m).set(item.id, original));
    setAlterados((m) => {
      const copia = new Map(m);
      const igual =
        limiteDoCampo(proximo.minimo) === limiteDoCampo(original.minimo) &&
        limiteDoCampo(proximo.maximo) === limiteDoCampo(original.maximo);
      if (igual) copia.delete(item.id);
      else copia.set(item.id, proximo);
      return copia;
    });
  };

  const todosDaPagina = itens.length > 0 && itens.every((i) => selecionados.has(i.id));
  const algunsDaPagina = itens.some((i) => selecionados.has(i.id));
  const marcarPagina = () =>
    setSelecionados((s) => {
      const copia = new Set(s);
      for (const i of itens) {
        if (todosDaPagina) copia.delete(i.id);
        else copia.add(i.id);
      }
      return copia;
    });

  const aplicarEmMassa = () => {
    const doMassa: Partial<Limites> = {};
    if (emMassa.minimo !== '') doMassa.minimo = emMassa.minimo;
    if (emMassa.maximo !== '') doMassa.maximo = emMassa.maximo;
    for (const item of itens.filter((i) => selecionados.has(i.id))) alterar(item, doMassa);
  };

  const comProblema = [...alterados.values()].filter((l) => problema(l) !== null).length;

  const salvar = async () => {
    const lista = [...alterados.entries()].map(([variacaoId, l]) => ({
      variacaoId,
      minimo: limiteDoCampo(l.minimo),
      maximo: limiteDoCampo(l.maximo),
    }));
    setSalvando(true);
    try {
      let total = 0;
      for (let i = 0; i < lista.length; i += LIMITE_EDICAO_EM_MASSA) {
        total += (await salvarMinimoMaximo({ itens: lista.slice(i, i + LIMITE_EDICAO_EM_MASSA) }))
          .alterados;
      }
      await Promise.all(
        CONSULTAS_ESTOQUE.map((queryKey) => cliente.invalidateQueries({ queryKey })),
      );
      setAlterados(new Map());
      setOriginais(new Map());
      setSelecionados(new Set());
      avisarSucesso(total === 1 ? '1 item atualizado.' : `${total} itens atualizados.`);
    } catch (e) {
      avisarErro(e);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Stack>
      <Group align="flex-end" gap="sm">
        <TextInput
          label="Buscar"
          placeholder="Produto, SKU, aparelho…"
          leftSection={<IconSearch size={16} />}
          onChange={(e) => alterarBusca(e.currentTarget.value)}
          w={240}
        />
        <Select
          label="Categoria"
          placeholder="Todas"
          clearable
          data={opcoes(categorias.data, [categoria])}
          value={categoria}
          onChange={filtrar(setCategoria)}
          w={180}
        />
        <SeletorModelo value={modelo} onChange={filtrar(setModelo)} w={220} />
        <Select
          label="Mostrar"
          placeholder="Todos os itens"
          clearable
          data={[
            { value: 'SEM_MINIMO', label: 'Sem mínimo definido' },
            { value: 'BAIXO', label: 'Estoque baixo' },
            { value: 'SEM', label: 'Sem estoque' },
            { value: 'COM', label: 'Com estoque' },
          ]}
          value={estoque}
          onChange={filtrar(setEstoque)}
          w={200}
        />
      </Group>

      <Paper withBorder p="sm">
        <Group align="flex-end" gap="sm">
          <Text size="sm" fw={500} mb={8}>
            {selecionados.size === 0
              ? 'Marque os itens para preencher vários de uma vez'
              : `Para os ${selecionados.size} marcados:`}
          </Text>
          <NumberInput
            label="Mínimo"
            size="xs"
            w={100}
            min={0}
            allowDecimal={false}
            allowNegative={false}
            value={emMassa.minimo}
            onChange={(v) => setEmMassa((m) => ({ ...m, minimo: v }))}
          />
          <NumberInput
            label="Máximo"
            size="xs"
            w={100}
            min={0}
            allowDecimal={false}
            allowNegative={false}
            value={emMassa.maximo}
            onChange={(v) => setEmMassa((m) => ({ ...m, maximo: v }))}
          />
          <Button
            size="xs"
            variant="light"
            onClick={aplicarEmMassa}
            disabled={selecionados.size === 0 || (emMassa.minimo === '' && emMassa.maximo === '')}
          >
            Preencher
          </Button>
        </Group>
      </Paper>

      {consulta.isError && <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>}
      {consulta.isLoading && <Loader />}

      {consulta.data && (
        <Paper withBorder>
          <Table.ScrollContainer minWidth={720}>
            <Table verticalSpacing={4}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th w={40}>
                    <Checkbox
                      aria-label="Marcar todos da página"
                      checked={todosDaPagina}
                      indeterminate={algunsDaPagina && !todosDaPagina}
                      onChange={marcarPagina}
                    />
                  </Table.Th>
                  <Table.Th>Item</Table.Th>
                  <Table.Th ta="right">Saldo</Table.Th>
                  <Table.Th w={120}>Mínimo</Table.Th>
                  <Table.Th w={120}>Máximo</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {itens.map((item) => {
                  const v = valor(item);
                  const erro = problema(v);
                  return (
                    <Table.Tr key={item.id} bg={alterados.has(item.id) ? 'yellow.0' : undefined}>
                      <Table.Td>
                        <Checkbox
                          aria-label={`Marcar ${item.sku}`}
                          checked={selecionados.has(item.id)}
                          onChange={() =>
                            setSelecionados((s) => {
                              const copia = new Set(s);
                              if (copia.has(item.id)) copia.delete(item.id);
                              else copia.add(item.id);
                              return copia;
                            })
                          }
                        />
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{descricaoItem(item)}</Text>
                        <Text size="xs" c="dimmed" ff="monospace">
                          {item.sku}
                        </Text>
                      </Table.Td>
                      <Table.Td ta="right">
                        <Text size="sm">{item.estoque?.quantidade ?? 0}</Text>
                      </Table.Td>
                      <Table.Td>
                        <NumberInput
                          aria-label={`Mínimo de ${item.sku}`}
                          size="xs"
                          min={0}
                          allowDecimal={false}
                          allowNegative={false}
                          placeholder="—"
                          value={v.minimo}
                          onChange={(minimo) => alterar(item, { minimo })}
                        />
                      </Table.Td>
                      <Table.Td>
                        <NumberInput
                          aria-label={`Máximo de ${item.sku}`}
                          size="xs"
                          min={0}
                          allowDecimal={false}
                          allowNegative={false}
                          placeholder="—"
                          value={v.maximo}
                          onChange={(maximo) => alterar(item, { maximo })}
                          error={erro}
                        />
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          {consulta.data.total === 0 && (
            <Text c="dimmed" ta="center" py="xl">
              Nenhum item encontrado.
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

      {alterados.size > 0 && (
        <Paper withBorder shadow="md" p="sm" pos="sticky" bottom={8} style={{ zIndex: 10 }}>
          <Group justify="space-between">
            <Text size="sm">
              {alterados.size === 1 ? '1 item alterado' : `${alterados.size} itens alterados`}
              {comProblema > 0 && (
                <Text span c="red" size="sm">
                  {' '}
                  · corrija {comProblema === 1 ? 'o máximo marcado' : 'os máximos marcados'}
                </Text>
              )}
            </Text>
            <Group gap="xs">
              <Button
                variant="default"
                onClick={() => {
                  setAlterados(new Map());
                  setOriginais(new Map());
                }}
                disabled={salvando}
              >
                Descartar
              </Button>
              <Button onClick={salvar} loading={salvando} disabled={comProblema > 0}>
                Salvar alterações
              </Button>
            </Group>
          </Group>
        </Paper>
      )}
    </Stack>
  );
}
