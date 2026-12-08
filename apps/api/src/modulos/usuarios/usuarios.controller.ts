import { Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  atualizarUsuarioSchema,
  criarUsuarioSchema,
  filtroUsuariosSchema,
  redefinirSenhaSchema,
  type AtualizarUsuario,
  type CriarUsuario,
  type FiltroUsuarios,
  type RedefinirSenha,
} from '@loja/shared';
import { Ctx, type Contexto, RequerPermissao } from '../../comum/contexto.js';
import { ConsultaValidada, CorpoValidado, ParamId } from '../../comum/validacao.js';
import { UsuariosService } from './usuarios.service.js';

@ApiTags('Usuários')
@ApiCookieAuth()
@Controller('usuarios')
@RequerPermissao('usuarios.gerenciar')
export class UsuariosController {
  constructor(private readonly usuarios: UsuariosService) {}

  @Get()
  @ApiOperation({ summary: 'Lista usuários da empresa' })
  listar(@Ctx() ctx: Contexto, @ConsultaValidada(filtroUsuariosSchema) filtro: FiltroUsuarios) {
    return this.usuarios.listar(ctx, filtro);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalha um usuário' })
  obter(@Ctx() ctx: Contexto, @ParamId() id: string) {
    return this.usuarios.obter(ctx, id);
  }

  @Post()
  @ApiOperation({ summary: 'Cadastra um usuário' })
  criar(@Ctx() ctx: Contexto, @CorpoValidado(criarUsuarioSchema) dados: CriarUsuario) {
    return this.usuarios.criar(ctx, dados);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Altera dados, perfil, lojas ou inativa um usuário' })
  atualizar(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(atualizarUsuarioSchema) dados: AtualizarUsuario,
  ) {
    return this.usuarios.atualizar(ctx, id, dados);
  }

  @Post(':id/redefinir-senha')
  @HttpCode(204)
  @ApiOperation({ summary: 'Define nova senha para o usuário e encerra as sessões dele' })
  redefinirSenha(
    @Ctx() ctx: Contexto,
    @ParamId() id: string,
    @CorpoValidado(redefinirSenhaSchema) dados: RedefinirSenha,
  ) {
    return this.usuarios.redefinirSenha(ctx, id, dados.novaSenha);
  }
}
