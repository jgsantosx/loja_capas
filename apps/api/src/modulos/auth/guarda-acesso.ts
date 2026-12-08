import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Permissao } from '@loja/shared';
import {
  CHAVE_PERMISSOES,
  CHAVE_PUBLICO,
  type RequisicaoComContexto,
} from '../../comum/contexto.js';
import { ErroNaoAutenticado, ErroSemPermissao } from '../../comum/erros.js';
import { NOME_COOKIE, SessoesService } from './sessoes.service.js';

/**
 * Guarda global: toda rota exige sessão válida (regra A1), exceto as marcadas com @Publico().
 * Também confere as permissões declaradas com @RequerPermissao().
 */
@Injectable()
export class GuardaAcesso implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessoes: SessoesService,
  ) {}

  async canActivate(execucao: ExecutionContext): Promise<boolean> {
    const alvos = [execucao.getHandler(), execucao.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(CHAVE_PUBLICO, alvos)) return true;

    const req = execucao.switchToHttp().getRequest<RequisicaoComContexto>();
    const token: unknown = req.cookies?.[NOME_COOKIE];
    if (typeof token !== 'string' || token.length === 0 || token.length > 200) {
      throw new ErroNaoAutenticado('Faça login para continuar.');
    }

    const contexto = await this.sessoes.validar(token, req.ip ?? null);
    if (!contexto) throw new ErroNaoAutenticado();
    req.contexto = contexto;

    const exigidas = this.reflector.getAllAndMerge<Permissao[]>(CHAVE_PERMISSOES, alvos);
    if (exigidas.some((p) => !contexto.permissoes.has(p))) throw new ErroSemPermissao();
    return true;
  }
}
