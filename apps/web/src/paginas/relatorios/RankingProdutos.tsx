import {
  type AgrupamentoRanking,
  AGRUPAMENTOS_RANKING,
  type LinhaRankingDto,
  type OrdemRanking,
  ORDENS_RANKING,
  type RankingDto,
  ROTULOS_ORDEM_RANKING,
} from '@loja/shared';
import {
  Alert,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
} from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';
import { useState } from 'react';
import { api, type Consulta, mensagemDeErro } from '../../api/cliente';
import { useRelatorio } from '../../api/relatorios';
import { avisarErro } from '../../componentes/avisos';
import { Paginacao } from '../../componentes/Paginacao';
import { baixarCsv, valorPlanilha } from '../../componentes/planilha';
import { dinheiro, inteiro, margem, NUMERO, useFiltrosRelatorio } from './comum';

const POR_PAGINA = 20;

/** O número que cada ordem destaca. */
const COLUNA_DA_ORDEM: Record<OrdemRanking, keyof LinhaRankingDto> = {
  VENDIDOS: 'vendidos',
  FATURAMENTO: 'faturamento',
  LUCRO: 'lucroBruto',
  SAIDA_TOTAL: 'saidaTotal',
  PERDAS: 'perdas',
};

export function RankingProdutos() {
  const f = useFiltrosRelatorio();
  const ordem: OrdemRanking = ORDENS_RANKING.find((o) => o === f.valor('ordem')) ?? 'VENDIDOS';
  const agrupar: AgrupamentoRanking =
    AGRUPAMENTOS_RANKING.find((a) => a === f.valor('por')) ?? 'SKU';
  const pagina = Number(f.valor('pagina') ?? 1) || 1;
  const filtro: Consulta = { ...f.periodo, ...f.itens, ordem, agrupar };
  const consulta = useRelatorio<RankingDto>(
    'produtos',
    { ...filtro, pagina, porPagina: POR_PAGINA },
    f.periodoValido,
  );
  const [baixando, setBaixando] = useState(false);
  const dados = consulta.data;
  const destaque = COLUNA_DA_ORDEM[ordem];
  const porSku = agrupar === 'SKU';

  const baixar = async () => {
    setBaixando(true);
    try {
      const linhas = await todasAsLinhas(filtro);
      baixarCsv(`produtos-${ordem.toLowerCase()}-${f.periodo.de}-a-${f.periodo.ate}`, [
        [
          'Posição',
          porSku ? 'SKU' : 'SKUs',
          'Item',
          'Vendidos',
          'Faturamento',
          'Custo',
          'Lucro bruto',
          'Saídas manuais',
          'Saída total',
          'Perdas',
          'Saldo na loja',
        ],
        ...linhas.map((l, i) => [
          i + 1,
          l.variacao ? l.variacao.sku : l.skus,
          l.variacao ? l.variacao.descricao : l.produto.nome,
          l.vendidos,
          valorPlanilha(l.faturamento),
          valorPlanilha(l.custo),
          valorPlanilha(l.lucroBruto),
          l.saidasManuais,
          l.saidaTotal,
          l.perdas,
          l.saldo,
        ]),
      ]);
    } catch (erro) {
      avisarErro(erro);
    } finally {
      setBaixando(false);
    }
  };

  const coluna = (chave: keyof LinhaRankingDto, titulo: string) => (
    <Table.Th style={NUMERO} fw={chave === destaque ? 700 : undefined}>
      {titulo}
    </Table.Th>
  );
  const celula = (chave: keyof LinhaRankingDto, texto: string) => (
    <Table.Td style={NUMERO} fw={chave === destaque ? 600 : undefined}>
      {texto}
    </Table.Td>
  );

  return (
    <Stack>
      <Group justify="space-between" align="flex-end">
        <Group align="flex-end" gap="sm">
          <Select
            label="Ordenar por"
            data={ORDENS_RANKING.map((o) => ({ value: o, label: ROTULOS_ORDEM_RANKING[o] }))}
            value={ordem}
            onChange={(v) => f.alterar({ ordem: v === 'VENDIDOS' ? null : v })}
            allowDeselect={false}
            w={200}
          />
          <SegmentedControl
            value={agrupar}
            onChange={(v) => f.alterar({ por: v === 'SKU' ? null : v })}
            data={[
              { value: 'SKU', label: 'Por SKU' },
              { value: 'PRODUTO', label: 'Por produto' },
            ]}
          />
        </Group>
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
      {dados &&
        (dados.total === 0 ? (
          <Text c="dimmed">Nada para mostrar no período com estes filtros.</Text>
        ) : (
          <>
            <Table.ScrollContainer minWidth={900}>
              <Table striped highlightOnHover>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th w={40}>#</Table.Th>
                    <Table.Th>{porSku ? 'Item' : 'Produto'}</Table.Th>
                    {coluna('vendidos', 'Vendidos')}
                    {coluna('faturamento', 'Faturamento')}
                    {coluna('lucroBruto', 'Lucro bruto')}
                    <Table.Th style={NUMERO}>Margem</Table.Th>
                    {coluna('saidaTotal', 'Saída total')}
                    {coluna('perdas', 'Perdas')}
                    <Table.Th style={NUMERO}>Saldo</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {dados.itens.map((l, i) => (
                    <Table.Tr key={l.variacao?.id ?? l.produto.id}>
                      <Table.Td c="dimmed">{(pagina - 1) * POR_PAGINA + i + 1}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{l.variacao ? l.variacao.descricao : l.produto.nome}</Text>
                        <Text size="xs" c="dimmed">
                          {l.variacao
                            ? l.variacao.sku
                            : `${l.skus} ${l.skus === 1 ? 'SKU' : 'SKUs'} com movimento`}
                        </Text>
                      </Table.Td>
                      {celula('vendidos', inteiro(l.vendidos))}
                      {celula('faturamento', dinheiro(l.faturamento))}
                      {celula('lucroBruto', dinheiro(l.lucroBruto))}
                      <Table.Td style={NUMERO}>{margem(l.lucroBruto, l.faturamento)}</Table.Td>
                      {celula('saidaTotal', inteiro(l.saidaTotal))}
                      {celula('perdas', inteiro(l.perdas))}
                      <Table.Td style={NUMERO}>{inteiro(l.saldo)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            <Paginacao
              total={dados.total}
              pagina={pagina}
              porPagina={POR_PAGINA}
              aoMudar={(p) => f.alterar({ pagina: p === 1 ? null : String(p) })}
            />
          </>
        ))}
      <Text size="xs" c="dimmed">
        Saída total = vendidos + saídas manuais (avaria, perda, uso interno, brinde, devolução…).
        Perdas = avaria, perda e faltas no inventário. Vendas e saídas canceladas não contam. Saldo
        é o de agora, na loja.
      </Text>
    </Stack>
  );
}

/** Todas as páginas do ranking, para a planilha (até 5.000 linhas). */
async function todasAsLinhas(filtro: Consulta): Promise<LinhaRankingDto[]> {
  const linhas: LinhaRankingDto[] = [];
  for (let pagina = 1; pagina <= 50; pagina++) {
    const r = await api<RankingDto>('/relatorios/produtos', {
      consulta: { ...filtro, pagina, porPagina: 100 },
    });
    linhas.push(...r.itens);
    if (linhas.length >= r.total) break;
  }
  return linhas;
}
