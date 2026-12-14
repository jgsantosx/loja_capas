import {
  DIAS_PARADO_OPCOES,
  DIAS_PARADO_PADRAO,
  type EstoqueParadoDto,
  type ItemParadoDto,
} from '@loja/shared';
import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { IconDownload, IconX } from '@tabler/icons-react';
import { useState } from 'react';
import { api, type Consulta, mensagemDeErro } from '../../api/cliente';
import { useRelatorio } from '../../api/relatorios';
import { avisarErro } from '../../componentes/avisos';
import { Paginacao } from '../../componentes/Paginacao';
import { baixarCsv, valorPlanilha } from '../../componentes/planilha';
import { dinheiro, Indicador, inteiro, NUMERO, useFiltrosRelatorio, ValorComBarra } from './comum';

const POR_PAGINA = 20;

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

export function EstoqueParado() {
  const f = useFiltrosRelatorio();
  const dias = DIAS_PARADO_OPCOES.find((d) => String(d) === f.valor('dias')) ?? DIAS_PARADO_PADRAO;
  const aparelho = f.valor('aparelho');
  const pagina = Number(f.valor('pagina') ?? 1) || 1;
  const filtro: Consulta = { ...f.itens, dias };
  const consulta = useRelatorio<EstoqueParadoDto>('estoque-parado', {
    ...filtro,
    aparelho,
    pagina,
    porPagina: POR_PAGINA,
  });
  const [baixando, setBaixando] = useState(false);
  const dados = consulta.data;
  const grupoEscolhido = dados?.grupos.find((g) => g.aparelho.chave === aparelho);
  const maiorGrupo = Math.max(0, ...(dados?.grupos.map((g) => g.valorCusto) ?? []));

  const baixar = async () => {
    setBaixando(true);
    try {
      const itens = await todosOsItens({ ...filtro, aparelho });
      baixarCsv(
        `estoque-parado-${dias}-dias${grupoEscolhido ? `-${grupoEscolhido.aparelho.nome}` : ''}`,
        [
          [
            'SKU',
            'Item',
            'Saldo',
            'Valor pelo custo',
            'Valor pelo preço',
            'Última venda',
            'Dias sem venda',
            'Ativo',
          ],
          ...itens.map((i) => [
            i.variacao.sku,
            i.variacao.descricao,
            i.saldo,
            valorPlanilha(i.valorCusto),
            valorPlanilha(i.valorVenda),
            i.ultimaVenda ? dataCurta(i.ultimaVenda) : 'nunca',
            i.diasParado,
            i.ativo ? 'sim' : 'não',
          ]),
        ],
      );
    } catch (erro) {
      avisarErro(erro);
    } finally {
      setBaixando(false);
    }
  };

  return (
    <Stack>
      <Group justify="space-between" align="flex-end">
        <Stack gap={4}>
          <Text size="sm">Sem venda há pelo menos</Text>
          <SegmentedControl
            value={String(dias)}
            onChange={(v) => f.alterar({ dias: v === String(DIAS_PARADO_PADRAO) ? null : v })}
            data={DIAS_PARADO_OPCOES.map((d) => ({ value: String(d), label: `${d} dias` }))}
          />
        </Stack>
        <Group gap="sm">
          {consulta.isFetching && <Loader size="sm" />}
          {dados && dados.total > 0 && (
            <Button
              variant="default"
              leftSection={<IconDownload size={16} />}
              loading={baixando}
              onClick={baixar}
            >
              Baixar planilha
            </Button>
          )}
        </Group>
      </Group>
      {consulta.isError && <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>}
      {dados && (
        <>
          <SimpleGrid cols={{ base: 2, md: 4 }}>
            <Indicador
              rotulo="Valor parado (custo)"
              valor={dinheiro(dados.totais.valorCusto)}
              detalhe={`Pelo preço de venda: ${dinheiro(dados.totais.valorVenda)}`}
            />
            <Indicador rotulo="SKUs parados" valor={inteiro(dados.totais.skus)} />
            <Indicador rotulo="Unidades paradas" valor={inteiro(dados.totais.unidades)} />
          </SimpleGrid>
          <Text size="xs" c="dimmed">
            Itens com saldo na loja e sem venda há {dias} dias ou mais. O que nunca vendeu conta
            desde que chegou na loja (item que chegou há menos tempo ainda não entra). Vendas
            canceladas não contam como venda.
          </Text>

          {dados.grupos.length > 0 && (
            <>
              <Title order={4}>Por aparelho</Title>
              <Table.ScrollContainer minWidth={640}>
                <Table highlightOnHover>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Aparelho</Table.Th>
                      <Table.Th style={{ ...NUMERO, width: '36%' }}>Valor parado (custo)</Table.Th>
                      <Table.Th style={NUMERO}>SKUs</Table.Th>
                      <Table.Th style={NUMERO}>Unidades</Table.Th>
                      <Table.Th style={NUMERO}>Maior tempo parado</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {dados.grupos.map((g) => {
                      const escolhido = g.aparelho.chave === aparelho;
                      return (
                        <Table.Tr
                          key={g.aparelho.chave}
                          bg={escolhido ? 'var(--mantine-primary-color-light)' : undefined}
                        >
                          <Table.Td>
                            <UnstyledButton
                              onClick={() =>
                                f.alterar({ aparelho: escolhido ? null : g.aparelho.chave })
                              }
                              aria-pressed={escolhido}
                            >
                              <Text size="sm" fw={escolhido ? 600 : undefined} td="underline">
                                {g.aparelho.marca ? `${g.aparelho.marca} ` : ''}
                                {g.aparelho.nome}
                              </Text>
                            </UnstyledButton>
                          </Table.Td>
                          <Table.Td>
                            <ValorComBarra
                              valor={g.valorCusto}
                              maximo={maiorGrupo}
                              texto={dinheiro(g.valorCusto)}
                            />
                          </Table.Td>
                          <Table.Td style={NUMERO}>{inteiro(g.skus)}</Table.Td>
                          <Table.Td style={NUMERO}>{inteiro(g.unidades)}</Table.Td>
                          <Table.Td style={NUMERO}>{inteiro(g.maiorDiasParado)} dias</Table.Td>
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
              <Text size="xs" c="dimmed">
                Um item que serve em vários aparelhos aparece em cada um deles (os totais acima
                contam cada item uma vez). Toque num aparelho para ver só os itens dele.
              </Text>
            </>
          )}

          <Group justify="space-between">
            <Title order={4}>
              Itens parados{grupoEscolhido ? `: ${grupoEscolhido.aparelho.nome}` : ''}
            </Title>
            {aparelho && (
              <Button
                variant="subtle"
                size="xs"
                leftSection={<IconX size={14} />}
                onClick={() => f.alterar({ aparelho: null })}
              >
                Ver todos
              </Button>
            )}
          </Group>
          {dados.total === 0 ? (
            <Text c="dimmed">Nenhum item parado com estes filtros.</Text>
          ) : (
            <>
              <TabelaItens itens={dados.itens} />
              <Paginacao
                total={dados.total}
                pagina={pagina}
                porPagina={POR_PAGINA}
                aoMudar={(p) => f.alterar({ pagina: p === 1 ? null : String(p) })}
              />
            </>
          )}
        </>
      )}
    </Stack>
  );
}

function TabelaItens({ itens }: { itens: ItemParadoDto[] }) {
  return (
    <Table.ScrollContainer minWidth={720}>
      <Table striped highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Item</Table.Th>
            <Table.Th style={NUMERO}>Saldo</Table.Th>
            <Table.Th style={NUMERO}>Valor (custo)</Table.Th>
            <Table.Th style={NUMERO}>Última venda</Table.Th>
            <Table.Th style={NUMERO}>Sem venda há</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {itens.map((i) => (
            <Table.Tr key={i.variacao.id}>
              <Table.Td>
                <Group gap="xs" wrap="nowrap">
                  <Text size="sm">{i.variacao.descricao}</Text>
                  {!i.ativo && (
                    <Badge size="xs" color="gray">
                      Inativo
                    </Badge>
                  )}
                </Group>
                <Text size="xs" c="dimmed">
                  {i.variacao.sku}
                </Text>
              </Table.Td>
              <Table.Td style={NUMERO}>{inteiro(i.saldo)}</Table.Td>
              <Table.Td style={NUMERO}>{dinheiro(i.valorCusto)}</Table.Td>
              <Table.Td style={NUMERO}>
                {i.ultimaVenda ? dataCurta(i.ultimaVenda) : 'Nunca vendeu'}
              </Table.Td>
              <Table.Td style={NUMERO}>{inteiro(i.diasParado)} dias</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

/** Todas as páginas dos itens parados, para a planilha (até 5.000 linhas). */
async function todosOsItens(filtro: Consulta): Promise<ItemParadoDto[]> {
  const itens: ItemParadoDto[] = [];
  for (let pagina = 1; pagina <= 50; pagina++) {
    const r = await api<EstoqueParadoDto>('/relatorios/estoque-parado', {
      consulta: { ...filtro, pagina, porPagina: 100 },
    });
    itens.push(...r.itens);
    if (itens.length >= r.total) break;
  }
  return itens;
}
