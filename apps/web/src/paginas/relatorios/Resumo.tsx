import { type ResumoRelatorioDto, ticketMedio } from '@loja/shared';
import { Alert, Anchor, Loader, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { Link } from 'react-router';
import { mensagemDeErro } from '../../api/cliente';
import { useRelatorio } from '../../api/relatorios';
import { dinheiro, Indicador, inteiro, margem, unidades, useFiltrosRelatorio } from './comum';

export function Resumo() {
  const f = useFiltrosRelatorio();
  const consulta = useRelatorio<ResumoRelatorioDto>(
    'resumo',
    { ...f.periodo, ...f.itens },
    f.periodoValido,
  );
  if (consulta.isError) return <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>;
  if (!consulta.data) return f.periodoValido ? <Loader /> : null;
  const { vendas, perdas, estoque } = consulta.data;
  // Ticket médio das vendas (antes das devoluções, que não são vendas).
  const ticket = ticketMedio(vendas.bruto - vendas.descontos, vendas.vendas);
  const avariaDefeito = {
    unidades: perdas.avaria.unidades + perdas.devolucoesDefeito.unidades,
    custo: perdas.avaria.custo + perdas.devolucoesDefeito.custo,
  };

  return (
    <Stack gap="lg">
      <Stack gap="xs">
        <Title order={4}>Vendas no período</Title>
        <SimpleGrid cols={{ base: 2, md: 4 }}>
          <Indicador
            rotulo="Faturamento"
            valor={dinheiro(vendas.faturamento)}
            detalhe={
              vendas.devolucoes > 0
                ? `Descontos ${dinheiro(vendas.descontos)} · devoluções ${dinheiro(vendas.devolucoes)}`
                : `Descontos: ${dinheiro(vendas.descontos)}`
            }
          />
          <Indicador
            rotulo="Lucro bruto"
            valor={dinheiro(vendas.lucroBruto)}
            detalhe={`Margem ${margem(vendas.lucroBruto, vendas.faturamento)} · custo ${dinheiro(vendas.custo)}`}
          />
          <Indicador
            rotulo="Vendas"
            valor={inteiro(vendas.vendas)}
            detalhe={ticket === null ? 'Nenhuma venda' : `Ticket médio ${dinheiro(ticket)}`}
          />
          <Indicador
            rotulo="Unidades vendidas"
            valor={inteiro(vendas.unidades)}
            detalhe={[
              vendas.unidadesDevolvidas > 0 &&
                `${inteiro(vendas.unidadesDevolvidas)} devolvida(s), já descontadas`,
              vendas.canceladas > 0
                ? `${vendas.canceladas} ${vendas.canceladas === 1 ? 'venda cancelada' : 'vendas canceladas'} (${dinheiro(vendas.valorCancelado)}), fora da conta`
                : 'Nenhuma venda cancelada',
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        </SimpleGrid>
        {f.temFiltroItens && (
          <Text size="xs" c="dimmed">
            Com filtro, cada venda entra só com os itens que passam nele (o ticket médio é desses
            itens).
          </Text>
        )}
        {vendas.unidadesSemCusto > 0 && (
          <Alert color="yellow">
            {unidades(vendas.unidadesSemCusto)} vendida(s) sem custo registrado (entraram sem
            custo): o lucro bruto está maior do que o real.
          </Alert>
        )}
      </Stack>

      <Stack gap="xs">
        <Title order={4}>Perdas no período</Title>
        <SimpleGrid cols={{ base: 2, md: 4 }}>
          <Indicador
            rotulo="Total de perdas"
            valor={dinheiro(perdas.total.custo)}
            detalhe={`${unidades(perdas.total.unidades)}, pelo custo`}
          />
          <Indicador
            rotulo="Avaria / defeito"
            valor={dinheiro(avariaDefeito.custo)}
            detalhe={
              perdas.devolucoesDefeito.unidades > 0
                ? `${unidades(avariaDefeito.unidades)}, ${inteiro(perdas.devolucoesDefeito.unidades)} devolvida(s) com defeito`
                : unidades(avariaDefeito.unidades)
            }
          />
          <Indicador
            rotulo="Perda / extravio"
            valor={dinheiro(perdas.perda.custo)}
            detalhe={unidades(perdas.perda.unidades)}
          />
          <Indicador
            rotulo="Faltas no inventário"
            valor={dinheiro(perdas.faltasInventario.custo)}
            detalhe={unidades(perdas.faltasInventario.unidades)}
          />
        </SimpleGrid>
        <Text size="xs" c="dimmed">
          Saídas canceladas não contam.{' '}
          {perdas.sobrasInventario.unidades > 0 &&
            `Sobras no inventário: ${unidades(perdas.sobrasInventario.unidades)} (${dinheiro(perdas.sobrasInventario.custo)}), não descontadas das perdas.`}
        </Text>
      </Stack>

      <Stack gap="xs">
        <Title order={4}>Estoque agora</Title>
        <SimpleGrid cols={{ base: 2, md: 4 }}>
          <Indicador
            rotulo="Valor pelo custo"
            valor={dinheiro(estoque.valorCusto)}
            detalhe={`Pelo preço de venda: ${dinheiro(estoque.valorVenda)}`}
          />
          <Indicador
            rotulo="Unidades em estoque"
            valor={inteiro(estoque.unidades)}
            detalhe={`Em ${inteiro(estoque.skusComSaldo)} ${estoque.skusComSaldo === 1 ? 'SKU' : 'SKUs'}`}
          />
          <Indicador
            rotulo="Produtos cadastrados"
            valor={inteiro(estoque.produtos)}
            detalhe={`${inteiro(estoque.skus)} SKUs ativos no catálogo`}
          />
          <Indicador
            rotulo="Sem estoque / baixo"
            valor={`${inteiro(estoque.semEstoque)} / ${inteiro(estoque.baixo)}`}
            detalhe={
              <Anchor component={Link} to="/estoque/reposicao" size="xs">
                Ver reposição
              </Anchor>
            }
          />
        </SimpleGrid>
        {estoque.skusNegativos > 0 && (
          <Alert color="yellow">
            {inteiro(estoque.skusNegativos)} SKU(s) com saldo negativo (faltam{' '}
            {unidades(-estoque.unidadesNegativas)} no total) ficam fora das unidades e dos valores
            acima. Saldo negativo quer dizer que saiu mais do que entrou: confira esses itens num
            inventário.
          </Alert>
        )}
        {estoque.skusSemCusto > 0 && (
          <Alert color="yellow">
            {inteiro(estoque.skusSemCusto)} SKU(s) com saldo e sem custo: o valor pelo custo está
            menor do que o real.
          </Alert>
        )}
      </Stack>
    </Stack>
  );
}
