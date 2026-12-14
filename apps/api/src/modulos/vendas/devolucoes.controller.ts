import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  cancelarDocumentoSchema,
  consultaValeSchema,
  criarDevolucaoSchema,
  filtroDevolucoesSchema,
  type CancelarDocumento,
  type ConsultaVale,
  type CriarDevolucao,
  type FiltroDevolucoes,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada, CorpoValidado, ParamId } from '../../comum/validacao.js';
import { DevolucoesService } from './devolucoes.service.js';

@ApiTags('Vendas')
@ApiCookieAuth()
@Controller('devolucoes')
export class DevolucoesController {
  constructor(private readonly devolucoes: DevolucoesService) {}

  @Get()
  @RequerPermissao('vendas.registrar')
  @ApiOperation({ summary: 'Devoluções da loja ativa (e vales-troca com saldo)' })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroDevolucoesSchema) filtro: FiltroDevolucoes) {
    return this.devolucoes.listar(ctx, filtro);
  }

  @Get('vale')
  @RequerPermissao('vendas.registrar')
  @ApiOperation({ summary: 'Saldo de um vale-troca, pelo número (para pagar no caixa)' })
  vale(@Ctx() ctx: Contexto, @ConsultaValidada(consultaValeSchema) consulta: ConsultaVale) {
    return this.devolucoes.vale(ctx, consulta.numero);
  }

  @Get(':id')
  @RequerPermissao('vendas.registrar')
  obter(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.devolucoes.obter(ctx, id);
  }

  /** Vale-troca: qualquer vendedor. Dinheiro: gerente, ou vendedor com autorização. */
  @Post()
  @RequerPermissao('vendas.registrar')
  @ApiOperation({
    summary: 'Devolve itens de uma venda: estoque, perda e restituição ao cliente, tudo ou nada',
  })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarDevolucaoSchema) dados: CriarDevolucao) {
    return this.devolucoes.criar(ctx, dados);
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  @RequerPermissao('vendas.cancelar')
  @ApiOperation({ summary: 'Cancela a devolução (os itens saem de novo e o vale deixa de valer)' })
  cancelar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(cancelarDocumentoSchema) dados: CancelarDocumento,
  ) {
    return this.devolucoes.cancelar(ctx, id, dados);
  }
}
