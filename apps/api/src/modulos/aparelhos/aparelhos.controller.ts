import { Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  atualizarMarcaAparelhoSchema,
  atualizarModeloSchema,
  criarApelidoSchema,
  criarMarcaAparelhoSchema,
  criarModeloSchema,
  filtroMarcasAparelhoSchema,
  filtroModelosSchema,
  type AtualizarMarcaAparelho,
  type AtualizarModelo,
  type CriarApelido,
  type CriarMarcaAparelho,
  type CriarModelo,
  type FiltroMarcasAparelho,
  type FiltroModelos,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada, CorpoValidado, ParamId } from '../../comum/validacao.js';
import { AparelhosService } from './aparelhos.service.js';

@ApiTags('Aparelhos')
@ApiCookieAuth()
@Controller('aparelhos')
export class AparelhosController {
  constructor(private readonly aparelhos: AparelhosService) {}

  @Get('conectores')
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({ summary: 'Conectores de carga (USB-C, Lightning…)' })
  listarConectores() {
    return this.aparelhos.listarConectores();
  }

  @Get('marcas')
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({ summary: 'Marcas de aparelho (catálogo padrão + próprias)' })
  listarMarcas(
    @Ctx() ctx: Contexto,
    @ConsultaValidada(filtroMarcasAparelhoSchema) filtro: FiltroMarcasAparelho,
  ) {
    return this.aparelhos.listarMarcas(ctx, filtro);
  }

  @Post('marcas')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Cadastra uma marca de aparelho própria' })
  criarMarca(
    @Ctx() ctx: Contexto,
    @CorpoValidado(criarMarcaAparelhoSchema) dados: CriarMarcaAparelho,
  ) {
    return this.aparelhos.criarMarca(ctx, dados);
  }

  @Patch('marcas/:id')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Altera ou inativa uma marca própria' })
  atualizarMarca(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarMarcaAparelhoSchema) dados: AtualizarMarcaAparelho,
  ) {
    return this.aparelhos.atualizarMarca(ctx, id, dados);
  }

  @Get('modelos')
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({ summary: 'Busca modelos por nome, marca ou apelido' })
  listarModelos(
    @Ctx() ctx: Contexto,
    @ConsultaValidada(filtroModelosSchema) filtro: FiltroModelos,
  ) {
    return this.aparelhos.listarModelos(ctx, filtro);
  }

  @Get('modelos/:id')
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({ summary: 'Detalha um modelo' })
  obterModelo(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.aparelhos.obterModelo(ctx, id);
  }

  @Post('modelos')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Cadastra um modelo próprio (ex.: lançamento ou variação 4G/5G)' })
  criarModelo(@Ctx() ctx: Contexto, @CorpoValidado(criarModeloSchema) dados: CriarModelo) {
    return this.aparelhos.criarModelo(ctx, dados);
  }

  @Patch('modelos/:id')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Altera ou inativa um modelo próprio' })
  atualizarModelo(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarModeloSchema) dados: AtualizarModelo,
  ) {
    return this.aparelhos.atualizarModelo(ctx, id, dados);
  }

  @Post('modelos/:id/apelidos')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({
    summary: 'Acrescenta um apelido de busca a um modelo (inclusive do catálogo padrão)',
  })
  adicionarApelido(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(criarApelidoSchema) dados: CriarApelido,
  ) {
    return this.aparelhos.adicionarApelido(ctx, id, dados.apelido);
  }

  @Delete('modelos/:id/apelidos/:apelidoId')
  @HttpCode(204)
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Remove um apelido criado pela loja' })
  removerApelido(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @ParamId('apelidoId') apelidoId: string,
  ) {
    return this.aparelhos.removerApelido(ctx, id, apelidoId);
  }
}
