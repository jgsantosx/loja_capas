import { Controller, Get, HttpCode, Put } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  atualizarMinimoMaximoSchema,
  filtroListaCompraSchema,
  filtroReposicaoSchema,
  type AtualizarMinimoMaximo,
  type FiltroListaCompra,
  type FiltroReposicao,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada, CorpoValidado } from '../../comum/validacao.js';
import { ReposicaoService } from './reposicao.service.js';

@ApiTags('Reposição')
@ApiCookieAuth()
@Controller('reposicao')
export class ReposicaoController {
  constructor(private readonly reposicao: ReposicaoService) {}

  @Get()
  @RequerPermissao('estoque.consultar')
  @ApiOperation({
    summary: 'Itens sem estoque ou com estoque baixo na loja ativa, com sugestão de compra',
  })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroReposicaoSchema) filtro: FiltroReposicao) {
    return this.reposicao.listar(ctx, filtro);
  }

  @Get('resumo')
  @RequerPermissao('estoque.consultar')
  @ApiOperation({ summary: 'Quantos itens estão sem estoque e com estoque baixo' })
  resumo(@Ctx() ctx: Contexto) {
    return this.reposicao.resumo(ctx);
  }

  @Get('fornecedores')
  @RequerPermissao('estoque.consultar')
  @ApiOperation({ summary: 'Itens a comprar agrupados por fornecedor' })
  fornecedores(@Ctx() ctx: Contexto) {
    return this.reposicao.fornecedores(ctx);
  }

  @Get('compra')
  @RequerPermissao('estoque.consultar')
  @ApiOperation({ summary: 'Lista de compra de um fornecedor (ou NENHUM)' })
  compra(
    @Ctx() ctx: Contexto,
    @ConsultaValidada(filtroListaCompraSchema) filtro: FiltroListaCompra,
  ) {
    return this.reposicao.listaCompra(ctx, filtro);
  }

  @Put('minimo-maximo')
  @HttpCode(200)
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Mínimo e máximo de vários SKUs na loja ativa' })
  minimoMaximo(
    @Ctx() ctx: Contexto,
    @CorpoValidado(atualizarMinimoMaximoSchema) dados: AtualizarMinimoMaximo,
  ) {
    return this.reposicao.atualizarMinimoMaximo(ctx, dados);
  }
}
