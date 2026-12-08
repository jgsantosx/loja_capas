import { Controller, Get, Patch, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  atualizarCategoriaSchema,
  atualizarCorSchema,
  atualizarItemListaSchema,
  criarCategoriaSchema,
  criarCorSchema,
  criarItemListaSchema,
  criarTipoSchema,
  filtroCategoriasSchema,
  filtroListaSchema,
  type AtualizarCategoria,
  type AtualizarCor,
  type AtualizarItemLista,
  type CriarCategoria,
  type CriarCor,
  type CriarItemLista,
  type CriarTipo,
  type FiltroCategorias,
  type FiltroLista,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada, CorpoValidado, ParamId } from '../../comum/validacao.js';
import { CategoriasService } from './categorias.service.js';
import { CoresService, MarcasService, MateriaisService } from './listas.service.js';

@ApiTags('Categorias')
@ApiCookieAuth()
@Controller('categorias')
export class CategoriasController {
  constructor(private readonly categorias: CategoriasService) {}

  @Get()
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({ summary: 'Categorias com seus tipos' })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroCategoriasSchema) filtro: FiltroCategorias) {
    return this.categorias.arvore(ctx, filtro);
  }

  @Post()
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Cria uma categoria' })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarCategoriaSchema) dados: CriarCategoria) {
    return this.categorias.criar(ctx, dados);
  }

  @Post(':id/tipos')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Cria um tipo dentro da categoria' })
  criarTipo(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(criarTipoSchema) dados: CriarTipo,
  ) {
    return this.categorias.criarTipo(ctx, id, dados);
  }

  @Patch(':id')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Altera ou inativa uma categoria ou um tipo' })
  atualizar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarCategoriaSchema) dados: AtualizarCategoria,
  ) {
    return this.categorias.atualizar(ctx, id, dados);
  }
}

@ApiTags('Marcas de acessório')
@ApiCookieAuth()
@Controller('marcas')
export class MarcasController {
  constructor(private readonly marcas: MarcasService) {}

  @Get()
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({ summary: 'Marcas de acessório (não confundir com marca do aparelho)' })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroListaSchema) filtro: FiltroLista) {
    return this.marcas.listar(ctx, filtro);
  }

  @Post()
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Cadastra uma marca de acessório' })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarItemListaSchema) dados: CriarItemLista) {
    return this.marcas.criar(ctx, dados);
  }

  @Patch(':id')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Altera ou inativa uma marca de acessório' })
  atualizar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarItemListaSchema) dados: AtualizarItemLista,
  ) {
    return this.marcas.atualizar(ctx, id, dados);
  }
}

@ApiTags('Cores')
@ApiCookieAuth()
@Controller('cores')
export class CoresController {
  constructor(private readonly cores: CoresService) {}

  @Get()
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({ summary: 'Cores' })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroListaSchema) filtro: FiltroLista) {
    return this.cores.listar(ctx, filtro);
  }

  @Post()
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Cadastra uma cor' })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarCorSchema) dados: CriarCor) {
    return this.cores.criar(ctx, dados);
  }

  @Patch(':id')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Altera ou inativa uma cor' })
  atualizar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarCorSchema) dados: AtualizarCor,
  ) {
    return this.cores.atualizar(ctx, id, dados);
  }
}

@ApiTags('Materiais')
@ApiCookieAuth()
@Controller('materiais')
export class MateriaisController {
  constructor(private readonly materiais: MateriaisService) {}

  @Get()
  @RequerPermissao('catalogo.consultar')
  @ApiOperation({ summary: 'Materiais' })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroListaSchema) filtro: FiltroLista) {
    return this.materiais.listar(ctx, filtro);
  }

  @Post()
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Cadastra um material' })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarItemListaSchema) dados: CriarItemLista) {
    return this.materiais.criar(ctx, dados);
  }

  @Patch(':id')
  @RequerPermissao('cadastros.gerenciar')
  @ApiOperation({ summary: 'Altera ou inativa um material' })
  atualizar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarItemListaSchema) dados: AtualizarItemLista,
  ) {
    return this.materiais.atualizar(ctx, id, dados);
  }
}
