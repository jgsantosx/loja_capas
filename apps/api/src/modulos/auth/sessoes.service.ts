import { Inject, Injectable } from '@nestjs/common';
import { permissoesDoPapel } from '@loja/shared';
import { and, eq, gt, lt, ne, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import type { Contexto } from '../../comum/contexto.js';
import { ENV, type Env } from '../../config/env.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import { empresas, lojas, sessoes, usuarios, usuariosLojas } from '../../db/schema/index.js';

export const NOME_COOKIE = 'sessao';

/** Renova a expiração no máximo a cada 5 minutos, para não escrever no banco a cada requisição. */
const INTERVALO_RENOVACAO_MS = 5 * 60 * 1000;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class SessoesService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private get duracaoMs(): number {
    return this.env.SESSAO_DURACAO_HORAS * 60 * 60 * 1000;
  }

  async criar(
    executor: Executor,
    dados: {
      usuarioId: string;
      lojaId: string | null;
      ip: string | null;
      userAgent: string | null;
    },
  ): Promise<{ token: string; sessaoId: string }> {
    const token = randomBytes(32).toString('base64url');
    const [sessao] = await executor
      .insert(sessoes)
      .values({
        tokenHash: hashToken(token),
        usuarioId: dados.usuarioId,
        lojaId: dados.lojaId,
        ip: dados.ip,
        userAgent: dados.userAgent?.slice(0, 300) ?? null,
        expiraEm: new Date(Date.now() + this.duracaoMs),
      })
      .returning({ id: sessoes.id });
    return { token, sessaoId: sessao!.id };
  }

  /**
   * Valida o token do cookie e monta o contexto da requisição. Devolve `null` se a sessão
   * não existe, expirou, ou se o usuário/empresa foi inativado.
   * A loja da sessão só vale se continuar ativa e acessível ao usuário.
   */
  async validar(token: string, ip: string | null): Promise<Contexto | null> {
    const [linha] = await this.banco
      .select({
        sessaoId: sessoes.id,
        ultimoAcessoEm: sessoes.ultimoAcessoEm,
        usuarioId: usuarios.id,
        empresaId: usuarios.empresaId,
        papel: usuarios.papel,
        lojaId: lojas.id,
        temVinculo: sql<boolean>`${usuariosLojas.lojaId} is not null`,
      })
      .from(sessoes)
      .innerJoin(usuarios, eq(usuarios.id, sessoes.usuarioId))
      .innerJoin(empresas, eq(empresas.id, usuarios.empresaId))
      .leftJoin(
        lojas,
        and(
          eq(lojas.id, sessoes.lojaId),
          eq(lojas.empresaId, usuarios.empresaId),
          eq(lojas.ativo, true),
        ),
      )
      .leftJoin(
        usuariosLojas,
        and(eq(usuariosLojas.usuarioId, usuarios.id), eq(usuariosLojas.lojaId, sessoes.lojaId)),
      )
      .where(
        and(
          eq(sessoes.tokenHash, hashToken(token)),
          gt(sessoes.expiraEm, sql`now()`),
          eq(usuarios.ativo, true),
          eq(empresas.ativo, true),
        ),
      );
    if (!linha) return null;

    if (Date.now() - linha.ultimoAcessoEm.getTime() > INTERVALO_RENOVACAO_MS) {
      await this.banco
        .update(sessoes)
        .set({ ultimoAcessoEm: new Date(), expiraEm: new Date(Date.now() + this.duracaoMs) })
        .where(eq(sessoes.id, linha.sessaoId));
    }

    const lojaValida = linha.lojaId && (linha.papel === 'ADMIN' || linha.temVinculo);
    return {
      sessaoId: linha.sessaoId,
      usuarioId: linha.usuarioId,
      empresaId: linha.empresaId,
      papel: linha.papel,
      permissoes: new Set(permissoesDoPapel(linha.papel)),
      lojaId: lojaValida ? linha.lojaId : null,
      ip,
    };
  }

  async definirLoja(sessaoId: string, lojaId: string): Promise<void> {
    await this.banco.update(sessoes).set({ lojaId }).where(eq(sessoes.id, sessaoId));
  }

  async encerrar(executor: Executor, sessaoId: string): Promise<void> {
    await executor.delete(sessoes).where(eq(sessoes.id, sessaoId));
  }

  /** Encerra todas as sessões do usuário, exceto (opcionalmente) a atual. */
  async encerrarDoUsuario(executor: Executor, usuarioId: string, exceto?: string): Promise<void> {
    await executor
      .delete(sessoes)
      .where(
        exceto
          ? and(eq(sessoes.usuarioId, usuarioId), ne(sessoes.id, exceto))
          : eq(sessoes.usuarioId, usuarioId),
      );
  }

  async limparExpiradas(executor: Executor): Promise<void> {
    await executor.delete(sessoes).where(lt(sessoes.expiraEm, sql`now()`));
  }
}
