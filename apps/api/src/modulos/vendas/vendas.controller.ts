import { Controller, Get, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  atualizarFormaPagamentoSchema,
  cancelarVendaSchema,
  criarFormaPagamentoSchema,
  criarVendaSchema,
  filtroFormasPagamentoSchema,
  filtroVendasSchema,
  pedirAutorizacaoSchema,
  type AtualizarFormaPagamento,
  type CancelarVenda,
  type CriarFormaPagamento,
  type CriarVenda,
  type FiltroFormasPagamento,
  type FiltroVendas,
  type PedirAutorizacao,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada, CorpoValidado, ParamId } from '../../comum/validacao.js';
import { AutorizacoesService } from './autorizacoes.service.js';
import { FormasPagamentoService } from './formas-pagamento.service.js';
import { VendasService } from './vendas.service.js';

@ApiTags('Vendas')
@ApiCookieAuth()
@Controller('vendas')
export class VendasController {
  constructor(private readonly vendas: VendasService) {}

  @Get('parametros')
  @RequerPermissao('vendas.registrar')
  @ApiOperation({ summary: 'Formas de pagamento e limite de desconto de quem está vendendo' })
  parametros(@Ctx() ctx: Contexto) {
    return this.vendas.parametros(ctx);
  }

  @Get()
  @RequerPermissao('vendas.registrar')
  @ApiOperation({ summary: 'Vendas da loja ativa, com o resumo por forma de pagamento' })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroVendasSchema) filtro: FiltroVendas) {
    return this.vendas.listar(ctx, filtro);
  }

  @Get(':id')
  @RequerPermissao('vendas.registrar')
  obter(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.vendas.obter(ctx, id);
  }

  @Post()
  @RequerPermissao('vendas.registrar')
  @ApiOperation({
    summary: 'Finaliza uma venda: itens, pagamentos e baixa do estoque, tudo ou nada',
  })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarVendaSchema) dados: CriarVenda) {
    return this.vendas.criar(ctx, dados);
  }

  /** O vendedor chega aqui; sem `vendas.cancelar`, precisa da autorização de um gerente. */
  @Post(':id/cancelar')
  @HttpCode(200)
  @RequerPermissao('vendas.registrar')
  @ApiOperation({ summary: 'Cancela a venda (os itens voltam ao estoque)' })
  cancelar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(cancelarVendaSchema) dados: CancelarVenda,
  ) {
    return this.vendas.cancelar(ctx, id, dados);
  }
}

@ApiTags('Vendas')
@ApiCookieAuth()
@Controller('autorizacoes')
export class AutorizacoesController {
  constructor(private readonly autorizacoes: AutorizacoesService) {}

  // Pede senha: mesmo limite de tentativas por IP do login (regra A4).
  @Post()
  @UseGuards(ThrottlerGuard)
  @RequerPermissao('vendas.registrar')
  @ApiOperation({
    summary: 'Gerente libera, com e-mail e senha, uma operação no caixa de outro usuário',
  })
  conceder(@Ctx() ctx: Contexto, @CorpoValidado(pedirAutorizacaoSchema) dados: PedirAutorizacao) {
    return this.autorizacoes.conceder(ctx, dados);
  }
}

@ApiTags('Vendas')
@ApiCookieAuth()
@Controller('formas-pagamento')
export class FormasPagamentoController {
  constructor(private readonly formas: FormasPagamentoService) {}

  @Get()
  @RequerPermissao('vendas.registrar')
  listar(
    @Ctx() ctx: Contexto,
    @ConsultaValidada(filtroFormasPagamentoSchema) filtro: FiltroFormasPagamento,
  ) {
    return this.formas.listar(ctx, filtro);
  }

  @Post()
  @RequerPermissao('cadastros.gerenciar')
  criar(
    @Ctx() ctx: Contexto,
    @CorpoValidado(criarFormaPagamentoSchema) dados: CriarFormaPagamento,
  ) {
    return this.formas.criar(ctx, dados);
  }

  @Patch(':id')
  @RequerPermissao('cadastros.gerenciar')
  atualizar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarFormaPagamentoSchema) dados: AtualizarFormaPagamento,
  ) {
    return this.formas.atualizar(ctx, id, dados);
  }
}
