import {
  type Agrupamento,
  AGRUPAMENTOS,
  agrupamentoSugerido,
  diasEntre,
  LIMITE_PERIODO_DIARIO,
  ROTULOS_AGRUPAMENTO,
  rotuloGrupo,
  type TotaisVendasDto,
  type VendasPeriodoDto,
} from '@loja/shared';
import {
  Alert,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';
import { mensagemDeErro } from '../../api/cliente';
import { useRelatorio } from '../../api/relatorios';
import { baixarCsv, valorPlanilha } from '../../componentes/planilha';
import {
  dinheiro,
  inteiro,
  margem,
  NUMERO,
  participacao,
  useFiltrosRelatorio,
  ValorComBarra,
} from './comum';

export function VendasPeriodo() {
  const f = useFiltrosRelatorio();
  const dias = diasEntre(f.periodo.de, f.periodo.ate) + 1;
  const escolhido = AGRUPAMENTOS.find((a) => a === f.valor('agrupar'));
  const agrupar: Agrupamento =
    escolhido && !(escolhido === 'DIA' && dias > LIMITE_PERIODO_DIARIO)
      ? escolhido
      : agrupamentoSugerido(f.periodo.de, f.periodo.ate);
  const consulta = useRelatorio<VendasPeriodoDto>(
    'vendas',
    { ...f.periodo, ...f.itens, agrupar },
    f.periodoValido,
  );
  const dados = consulta.data;

  return (
    <Stack>
      <Group justify="space-between">
        <SegmentedControl
          value={agrupar}
          onChange={(v) => f.alterar({ agrupar: v })}
          data={AGRUPAMENTOS.map((a) => ({
            value: a,
            label: ROTULOS_AGRUPAMENTO[a],
            disabled: a === 'DIA' && dias > LIMITE_PERIODO_DIARIO,
          }))}
        />
        <Group gap="sm">
          {consulta.isFetching && <Loader size="sm" />}
          {dados && (
            <Button
              variant="default"
              leftSection={<IconDownload size={16} />}
              onClick={() => baixarPlanilhaVendas(dados, f.periodo)}
            >
              Baixar planilha
            </Button>
          )}
        </Group>
      </Group>
      {consulta.isError && <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>}
      {dados && (
        <>
          <TabelaVendas
            titulo="Período"
            linhas={dados.grupos.map((g) => ({
              chave: g.inicio,
              nome: rotuloGrupo(g.inicio, g.fim, dados.agrupar),
              ...g,
            }))}
            total={dados.total}
          />
          <Title order={4} mt="md">
            Por categoria
          </Title>
          {dados.porCategoria.length === 0 ? (
            <Text c="dimmed">Nenhuma venda no período.</Text>
          ) : (
            <TabelaVendas
              titulo="Categoria"
              linhas={dados.porCategoria.map((c) => ({
                chave: c.categoria.id,
                nome: c.categoria.nome,
                ...c,
              }))}
              total={dados.total}
              comParticipacao
            />
          )}
          <Text size="xs" c="dimmed">
            Só vendas finalizadas: as canceladas ficam fora. O faturamento já desconta os descontos
            e as devoluções (no dia em que o cliente devolveu); o lucro bruto é o faturamento menos
            o custo das mercadorias vendidas (o custo médio na hora da venda), sem o custo do que
            foi devolvido.
          </Text>
        </>
      )}
    </Stack>
  );
}

interface LinhaTabela extends TotaisVendasDto {
  chave: string;
  nome: string;
}

function TabelaVendas({
  titulo,
  linhas,
  total,
  comParticipacao = false,
}: {
  titulo: string;
  linhas: LinhaTabela[];
  total: TotaisVendasDto;
  comParticipacao?: boolean;
}) {
  const maior = Math.max(0, ...linhas.map((l) => l.faturamento));
  // A coluna de devoluções só aparece quando houve alguma.
  const comDevolucoes = total.devolucoes > 0;
  return (
    <Table.ScrollContainer minWidth={760}>
      <Table striped highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>{titulo}</Table.Th>
            <Table.Th style={{ ...NUMERO, width: '32%' }}>Faturamento</Table.Th>
            {comParticipacao && <Table.Th style={NUMERO}>Participação</Table.Th>}
            {comDevolucoes && <Table.Th style={NUMERO}>Devoluções</Table.Th>}
            <Table.Th style={NUMERO}>Vendas</Table.Th>
            <Table.Th style={NUMERO}>Unidades</Table.Th>
            <Table.Th style={NUMERO}>Lucro bruto</Table.Th>
            <Table.Th style={NUMERO}>Margem</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {linhas.map((l) => (
            <Table.Tr key={l.chave}>
              <Table.Td style={{ whiteSpace: 'nowrap' }}>{l.nome}</Table.Td>
              <Table.Td>
                <ValorComBarra
                  valor={l.faturamento}
                  maximo={maior}
                  texto={dinheiro(l.faturamento)}
                />
              </Table.Td>
              {comParticipacao && (
                <Table.Td style={NUMERO}>{participacao(l.faturamento, total.faturamento)}</Table.Td>
              )}
              {comDevolucoes && (
                <Table.Td style={NUMERO}>
                  {l.devolucoes > 0 ? `− ${dinheiro(l.devolucoes)}` : '—'}
                </Table.Td>
              )}
              <Table.Td style={NUMERO}>{inteiro(l.vendas)}</Table.Td>
              <Table.Td style={NUMERO}>{inteiro(l.unidades)}</Table.Td>
              <Table.Td style={NUMERO}>{dinheiro(l.lucroBruto)}</Table.Td>
              <Table.Td style={NUMERO}>{margem(l.lucroBruto, l.faturamento)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
        {!comParticipacao && (
          <Table.Tfoot>
            <Table.Tr fw={600}>
              <Table.Td>Total</Table.Td>
              <Table.Td style={NUMERO}>{dinheiro(total.faturamento)}</Table.Td>
              {comDevolucoes && <Table.Td style={NUMERO}>− {dinheiro(total.devolucoes)}</Table.Td>}
              <Table.Td style={NUMERO}>{inteiro(total.vendas)}</Table.Td>
              <Table.Td style={NUMERO}>{inteiro(total.unidades)}</Table.Td>
              <Table.Td style={NUMERO}>{dinheiro(total.lucroBruto)}</Table.Td>
              <Table.Td style={NUMERO}>{margem(total.lucroBruto, total.faturamento)}</Table.Td>
            </Table.Tr>
          </Table.Tfoot>
        )}
      </Table>
    </Table.ScrollContainer>
  );
}

function baixarPlanilhaVendas(dados: VendasPeriodoDto, periodo: { de: string; ate: string }) {
  const linha = (nome: string, t: TotaisVendasDto) => [
    nome,
    t.vendas,
    t.unidades,
    valorPlanilha(t.bruto),
    valorPlanilha(t.descontos),
    valorPlanilha(t.devolucoes),
    valorPlanilha(t.faturamento),
    valorPlanilha(t.custo),
    valorPlanilha(t.lucroBruto),
  ];
  baixarCsv(`vendas-${periodo.de}-a-${periodo.ate}`, [
    [
      'Período',
      'Vendas',
      'Unidades',
      'Valor bruto',
      'Descontos',
      'Devoluções',
      'Faturamento',
      'Custo',
      'Lucro bruto',
    ],
    ...dados.grupos.map((g) => linha(g.inicio === g.fim ? g.inicio : `${g.inicio} a ${g.fim}`, g)),
    linha('Total', dados.total),
  ]);
}
