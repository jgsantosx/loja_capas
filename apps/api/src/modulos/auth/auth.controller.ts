import { Controller, Get, HttpCode, Inject, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  loginSchema,
  selecionarLojaSchema,
  trocarSenhaSchema,
  type Login,
  type SelecionarLoja,
  type SessaoDto,
  type TrocarSenha,
} from '@loja/shared';
import type { CookieOptions, Request, Response } from 'express';
import { Ctx, type Contexto, Publico } from '../../comum/contexto.js';
import { CorpoValidado } from '../../comum/validacao.js';
import { ENV, type Env } from '../../config/env.js';
import { AuthService } from './auth.service.js';
import { NOME_COOKIE } from './sessoes.service.js';

/** O cookie dura até 30 dias; quem decide a expiração real (por inatividade) é o servidor. */
const VALIDADE_COOKIE_MS = 30 * 24 * 60 * 60 * 1000;

@ApiTags('Autenticação')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private get opcoesCookie(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.env.COOKIE_SEGURO,
      sameSite: 'lax',
      path: '/',
    };
  }

  @Post('login')
  @Publico()
  @HttpCode(200)
  // Limite de tentativas por IP (regra A4), configurado no AppModule.
  @UseGuards(ThrottlerGuard)
  @ApiOperation({ summary: 'Entra no sistema; grava o cookie de sessão' })
  async login(
    @CorpoValidado(loginSchema) dados: Login,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessaoDto> {
    const { token, sessao } = await this.auth.login(dados, {
      ip: req.ip ?? null,
      userAgent: req.get('user-agent') ?? null,
    });
    res.cookie(NOME_COOKIE, token, { ...this.opcoesCookie, maxAge: VALIDADE_COOKIE_MS });
    return sessao;
  }

  @Post('logout')
  @HttpCode(204)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Encerra a sessão atual' })
  async logout(@Ctx() ctx: Contexto, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(ctx);
    res.clearCookie(NOME_COOKIE, this.opcoesCookie);
  }

  @Get('sessao')
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Usuário, empresa, loja ativa e permissões da sessão' })
  sessao(@Ctx() ctx: Contexto): Promise<SessaoDto> {
    return this.auth.sessaoAtual(ctx);
  }

  @Put('sessao/loja')
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Escolhe a loja em que o usuário vai operar' })
  selecionarLoja(
    @Ctx() ctx: Contexto,
    @CorpoValidado(selecionarLojaSchema) dados: SelecionarLoja,
  ): Promise<SessaoDto> {
    return this.auth.selecionarLoja(ctx, dados.lojaId);
  }

  @Put('senha')
  @HttpCode(204)
  // Confere a senha atual: mesmo limite de tentativas por IP do login (regra A4).
  @UseGuards(ThrottlerGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Troca a própria senha (encerra as outras sessões)' })
  trocarSenha(
    @Ctx() ctx: Contexto,
    @CorpoValidado(trocarSenhaSchema) dados: TrocarSenha,
  ): Promise<void> {
    return this.auth.trocarSenha(ctx, dados);
  }
}
