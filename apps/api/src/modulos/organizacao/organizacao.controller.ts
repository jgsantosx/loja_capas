import { Controller, Get, Patch, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  atualizarEmpresaSchema,
  atualizarLojaSchema,
  criarLojaSchema,
  type AtualizarEmpresa,
  type AtualizarLoja,
  type CriarLoja,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { CorpoValidado, ParamId } from '../../comum/validacao.js';
import { EmpresaService } from './empresa.service.js';
import { LojasService } from './lojas.service.js';

@ApiTags('Empresa')
@ApiCookieAuth()
@Controller('empresa')
export class EmpresaController {
  constructor(private readonly empresas: EmpresaService) {}

  @Get()
  @ApiOperation({ summary: 'Dados e configurações da empresa do usuário logado' })
  obter(@Ctx() ctx: Contexto) {
    return this.empresas.obter(ctx.empresaId);
  }

  @Patch()
  @RequerPermissao('empresa.configurar')
  @ApiOperation({ summary: 'Altera nome, documento e/ou configurações (parcial)' })
  atualizar(@Ctx() ctx: Contexto, @CorpoValidado(atualizarEmpresaSchema) dados: AtualizarEmpresa) {
    return this.empresas.atualizar(ctx, dados);
  }
}

@ApiTags('Lojas')
@ApiCookieAuth()
@Controller('lojas')
export class LojasController {
  constructor(private readonly lojas: LojasService) {}

  @Get()
  @ApiOperation({ summary: 'Lojas visíveis para o usuário' })
  listar(@Ctx() ctx: Contexto) {
    return this.lojas.listar(ctx);
  }

  @Post()
  @RequerPermissao('lojas.gerenciar')
  @ApiOperation({ summary: 'Cadastra uma loja' })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarLojaSchema) dados: CriarLoja) {
    return this.lojas.criar(ctx, dados);
  }

  @Patch(':id')
  @RequerPermissao('lojas.gerenciar')
  @ApiOperation({ summary: 'Altera ou inativa uma loja' })
  atualizar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarLojaSchema) dados: AtualizarLoja,
  ) {
    return this.lojas.atualizar(ctx, id, dados);
  }
}
