import { Controller, Delete, Get, HttpCode, Patch, Post, Put } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  atualizarEstoqueSchema,
  cancelarDocumentoSchema,
  contarItensSchema,
  criarEntradaSchema,
  criarInventarioSchema,
  criarSaidaSchema,
  filtroDocumentosSchema,
  filtroInventariosSchema,
  filtroMovimentacoesSchema,
  importacaoSchema,
  type AtualizarEstoque,
  type CancelarDocumento,
  type ContarItens,
  type CriarEntrada,
  type CriarInventario,
  type CriarSaida,
  type FiltroDocumentos,
  type FiltroInventarios,
  type FiltroMovimentacoes,
  type Importacao,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada, CorpoValidado, ParamId } from '../../comum/validacao.js';
import { EntradasService } from './entradas.service.js';
import { EstoqueService } from './estoque.service.js';
import { ImportacaoService } from './importacao.service.js';
import { InventariosService } from './inventarios.service.js';
import { SaidasService } from './saidas.service.js';

@ApiTags('Estoque')
@ApiCookieAuth()
@Controller('estoque')
export class EstoqueController {
  constructor(private readonly estoque: EstoqueService) {}

  @Get('conferencia')
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Saldos que não batem com a soma das movimentações (regra E3)' })
  conferir(@Ctx() ctx: Contexto) {
    return this.estoque.conferir(ctx);
  }

  @Get('variacoes/:id')
  @RequerPermissao('estoque.consultar')
  @ApiOperation({ summary: 'Saldo do SKU em cada loja' })
  saldos(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.estoque.saldos(ctx, id);
  }

  @Patch('variacoes/:id')
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Mínimo, máximo e localização do SKU na loja ativa' })
  atualizar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarEstoqueSchema) dados: AtualizarEstoque,
  ) {
    return this.estoque.atualizar(ctx, id, dados);
  }

  @Get('variacoes/:id/movimentacoes')
  @RequerPermissao('estoque.consultar')
  @ApiOperation({ summary: 'Extrato do SKU na loja ativa (mais recente primeiro)' })
  extrato(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @ConsultaValidada(filtroMovimentacoesSchema) filtro: FiltroMovimentacoes,
  ) {
    return this.estoque.extrato(ctx, id, filtro);
  }
}

@ApiTags('Estoque')
@ApiCookieAuth()
@Controller('entradas')
export class EntradasController {
  constructor(private readonly entradas: EntradasService) {}

  @Get()
  @RequerPermissao('estoque.consultar')
  @ApiOperation({ summary: 'Entradas da loja ativa' })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroDocumentosSchema) filtro: FiltroDocumentos) {
    return this.entradas.listar(ctx, filtro);
  }

  @Get(':id')
  @RequerPermissao('estoque.consultar')
  obter(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.entradas.obter(ctx, id);
  }

  @Post()
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Registra uma entrada (compra) e soma ao estoque' })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarEntradaSchema) dados: CriarEntrada) {
    return this.entradas.criar(ctx, dados);
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Cancela a entrada (estorna os itens)' })
  cancelar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(cancelarDocumentoSchema) dados: CancelarDocumento,
  ) {
    return this.entradas.cancelar(ctx, id, dados);
  }
}

@ApiTags('Estoque')
@ApiCookieAuth()
@Controller('saidas')
export class SaidasController {
  constructor(private readonly saidas: SaidasService) {}

  @Get()
  @RequerPermissao('estoque.consultar')
  @ApiOperation({ summary: 'Saídas (perdas, avarias, devoluções…) da loja ativa' })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroDocumentosSchema) filtro: FiltroDocumentos) {
    return this.saidas.listar(ctx, filtro);
  }

  @Get(':id')
  @RequerPermissao('estoque.consultar')
  obter(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.saidas.obter(ctx, id);
  }

  @Post()
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Registra uma saída que não é venda' })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarSaidaSchema) dados: CriarSaida) {
    return this.saidas.criar(ctx, dados);
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Cancela a saída (os itens voltam ao estoque)' })
  cancelar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(cancelarDocumentoSchema) dados: CancelarDocumento,
  ) {
    return this.saidas.cancelar(ctx, id, dados);
  }
}

@ApiTags('Estoque')
@ApiCookieAuth()
@Controller('inventarios')
export class InventariosController {
  constructor(private readonly inventarios: InventariosService) {}

  @Get()
  @RequerPermissao('estoque.consultar')
  @ApiOperation({ summary: 'Inventários (contagens) da loja ativa' })
  listar(
    @Ctx() ctx: Contexto,
    @ConsultaValidada(filtroInventariosSchema) filtro: FiltroInventarios,
  ) {
    return this.inventarios.listar(ctx, filtro);
  }

  @Get(':id')
  @RequerPermissao('estoque.consultar')
  obter(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.inventarios.obter(ctx, id);
  }

  @Post()
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Abre um inventário' })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarInventarioSchema) dados: CriarInventario) {
    return this.inventarios.criar(ctx, dados);
  }

  @Put(':id/itens')
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Lança contagens (definir ou somar)' })
  contar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(contarItensSchema) dados: ContarItens,
  ) {
    return this.inventarios.contar(ctx, id, dados);
  }

  @Delete(':id/itens/:variacaoId')
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Tira um item da contagem' })
  removerItem(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @ParamId('variacaoId') variacaoId: string,
  ) {
    return this.inventarios.removerItem(ctx, id, variacaoId);
  }

  @Post(':id/finalizar')
  @HttpCode(200)
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Finaliza: ajusta o saldo de cada item contado' })
  finalizar(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.inventarios.finalizar(ctx, id);
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  @RequerPermissao('estoque.movimentar')
  @ApiOperation({ summary: 'Cancela um inventário aberto (nada muda no estoque)' })
  cancelar(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.inventarios.cancelar(ctx, id);
  }
}

@ApiTags('Estoque')
@ApiCookieAuth()
@Controller('importacoes')
export class ImportacoesController {
  constructor(private readonly importacao: ImportacaoService) {}

  @Post('simular')
  @HttpCode(200)
  @RequerPermissao('cadastros.gerenciar', 'estoque.movimentar')
  @ApiOperation({ summary: 'Confere a planilha e mostra o que seria feito, sem gravar nada' })
  simular(@Ctx() ctx: Contexto, @CorpoValidado(importacaoSchema) dados: Importacao) {
    return this.importacao.simular(ctx, dados);
  }

  @Post()
  @RequerPermissao('cadastros.gerenciar', 'estoque.movimentar')
  @ApiOperation({
    summary: 'Importa a planilha: cadastra itens novos e define o saldo da loja (tudo ou nada)',
  })
  importar(@Ctx() ctx: Contexto, @CorpoValidado(importacaoSchema) dados: Importacao) {
    return this.importacao.importar(ctx, dados);
  }
}
