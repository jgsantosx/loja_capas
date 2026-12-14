import { Controller, Get } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  filtroEstoqueParadoSchema,
  filtroRankingSchema,
  filtroRelatorioSchema,
  filtroVendasPeriodoSchema,
  type FiltroEstoqueParado,
  type FiltroRanking,
  type FiltroRelatorio,
  type FiltroVendasPeriodo,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada } from '../../comum/validacao.js';
import { RelatoriosService } from './relatorios.service.js';

@ApiTags('Relatórios')
@ApiCookieAuth()
@Controller('relatorios')
export class RelatoriosController {
  constructor(private readonly relatorios: RelatoriosService) {}

  @Get('resumo')
  @RequerPermissao('relatorios.consultar')
  @ApiOperation({ summary: 'Indicadores do período: vendas, lucro bruto, perdas e estoque agora' })
  resumo(@Ctx() ctx: Contexto, @ConsultaValidada(filtroRelatorioSchema) filtro: FiltroRelatorio) {
    return this.relatorios.resumo(ctx, filtro);
  }

  @Get('vendas')
  @RequerPermissao('relatorios.consultar')
  @ApiOperation({ summary: 'Vendas e faturamento por dia, semana ou mês, e por categoria' })
  vendas(
    @Ctx() ctx: Contexto,
    @ConsultaValidada(filtroVendasPeriodoSchema) filtro: FiltroVendasPeriodo,
  ) {
    return this.relatorios.vendas(ctx, filtro);
  }

  @Get('produtos')
  @RequerPermissao('relatorios.consultar')
  @ApiOperation({ summary: 'Ranking: mais vendidos, faturamento, lucro, maior saída, perdas' })
  produtos(@Ctx() ctx: Contexto, @ConsultaValidada(filtroRankingSchema) filtro: FiltroRanking) {
    return this.relatorios.ranking(ctx, filtro);
  }

  @Get('estoque-parado')
  @RequerPermissao('relatorios.consultar')
  @ApiOperation({ summary: 'Itens com saldo e sem venda há N dias, agrupados por aparelho' })
  estoqueParado(
    @Ctx() ctx: Contexto,
    @ConsultaValidada(filtroEstoqueParadoSchema) filtro: FiltroEstoqueParado,
  ) {
    return this.relatorios.estoqueParado(ctx, filtro);
  }

  @Get('movimento')
  @RequerPermissao('relatorios.consultar')
  @ApiOperation({
    summary: 'Movimento do estoque no período (saldo inicial, entradas, saídas, saldo final)',
  })
  movimento(
    @Ctx() ctx: Contexto,
    @ConsultaValidada(filtroRelatorioSchema) filtro: FiltroRelatorio,
  ) {
    return this.relatorios.movimento(ctx, filtro);
  }
}
