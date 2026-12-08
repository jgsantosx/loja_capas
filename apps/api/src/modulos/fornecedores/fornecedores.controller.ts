import { Controller, Get, Patch, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  atualizarFornecedorSchema,
  criarFornecedorSchema,
  filtroFornecedoresSchema,
  type AtualizarFornecedor,
  type CriarFornecedor,
  type FiltroFornecedores,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada, CorpoValidado, ParamId } from '../../comum/validacao.js';
import { FornecedoresService } from './fornecedores.service.js';

@ApiTags('Fornecedores')
@ApiCookieAuth()
@Controller('fornecedores')
@RequerPermissao('cadastros.gerenciar')
export class FornecedoresController {
  constructor(private readonly fornecedores: FornecedoresService) {}

  @Get()
  @ApiOperation({ summary: 'Lista e busca fornecedores' })
  listar(
    @Ctx() ctx: Contexto,
    @ConsultaValidada(filtroFornecedoresSchema) filtro: FiltroFornecedores,
  ) {
    return this.fornecedores.listar(ctx, filtro);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalha um fornecedor' })
  obter(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.fornecedores.obter(ctx, id);
  }

  @Post()
  @ApiOperation({ summary: 'Cadastra um fornecedor' })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarFornecedorSchema) dados: CriarFornecedor) {
    return this.fornecedores.criar(ctx, dados);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Altera ou inativa um fornecedor' })
  atualizar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarFornecedorSchema) dados: AtualizarFornecedor,
  ) {
    return this.fornecedores.atualizar(ctx, id, dados);
  }
}
