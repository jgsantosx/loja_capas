import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Papel, Permissao } from '@loja/shared';
import type { Request } from 'express';
import { ErroNaoAutenticado } from './erros.js';

/**
 * Quem está fazendo a requisição. Montado pela GuardaAcesso a partir da sessão e passado
 * explicitamente aos serviços: toda consulta é filtrada por `empresaId` (regra A2).
 */
export interface Contexto {
  usuarioId: string;
  empresaId: string;
  /** Loja ativa da sessão; `null` se o usuário ainda não escolheu. */
  lojaId: string | null;
  papel: Papel;
  permissoes: ReadonlySet<Permissao>;
  sessaoId: string;
  ip: string | null;
}

export type RequisicaoComContexto = Request & { contexto?: Contexto };

export const Ctx = createParamDecorator((_dados: unknown, execucao: ExecutionContext) => {
  const req = execucao.switchToHttp().getRequest<RequisicaoComContexto>();
  if (!req.contexto) throw new ErroNaoAutenticado();
  return req.contexto;
});

export const CHAVE_PUBLICO = 'rota:publica';
export const CHAVE_PERMISSOES = 'rota:permissoes';

/** Rota acessível sem login (ex.: login, saúde). */
export const Publico = () => SetMetadata(CHAVE_PUBLICO, true);

/** Exige todas as permissões listadas (além de estar logado). */
export const RequerPermissao = (...permissoes: Permissao[]) =>
  SetMetadata(CHAVE_PERMISSOES, permissoes);
