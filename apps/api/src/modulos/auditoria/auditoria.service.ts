import { Inject, Injectable } from '@nestjs/common';
import type { AcaoAuditoria, FiltroAuditoria, Pagina, RegistroAuditoriaDto } from '@loja/shared';
import { and, desc, eq, gte, lte, type SQL } from 'drizzle-orm';
import { sanitizar } from '../../comum/auditoria-diff.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import { auditoria, usuarios } from '../../db/schema/index.js';

/** Quem gerou o evento. O `Contexto` da requisição já satisfaz esta interface. */
export interface OrigemAuditoria {
  empresaId: string;
  usuarioId: string | null;
  ip: string | null;
}

export interface EventoAuditoria {
  entidade: string;
  entidadeId?: string | null;
  acao: AcaoAuditoria;
  antes?: Record<string, unknown> | null;
  depois?: Record<string, unknown> | null;
}

@Injectable()
export class AuditoriaService {
  constructor(@Inject(BANCO) private readonly banco: Banco) {}

  /**
   * Grava um evento. Passe a transação em andamento como `executor` para que o registro
   * só exista se a alteração for confirmada.
   */
  async registrar(executor: Executor, origem: OrigemAuditoria, evento: EventoAuditoria) {
    await executor.insert(auditoria).values({
      empresaId: origem.empresaId,
      usuarioId: origem.usuarioId,
      ip: origem.ip,
      entidade: evento.entidade,
      entidadeId: evento.entidadeId ?? null,
      acao: evento.acao,
      antes: evento.antes ? (sanitizar(evento.antes) as Record<string, unknown>) : null,
      depois: evento.depois ? (sanitizar(evento.depois) as Record<string, unknown>) : null,
    });
  }

  async listar(empresaId: string, filtro: FiltroAuditoria): Promise<Pagina<RegistroAuditoriaDto>> {
    const condicoes: SQL[] = [eq(auditoria.empresaId, empresaId)];
    if (filtro.entidade) condicoes.push(eq(auditoria.entidade, filtro.entidade));
    if (filtro.entidadeId) condicoes.push(eq(auditoria.entidadeId, filtro.entidadeId));
    if (filtro.usuarioId) condicoes.push(eq(auditoria.usuarioId, filtro.usuarioId));
    if (filtro.acao) condicoes.push(eq(auditoria.acao, filtro.acao));
    if (filtro.de) condicoes.push(gte(auditoria.criadoEm, filtro.de));
    if (filtro.ate) condicoes.push(lte(auditoria.criadoEm, filtro.ate));
    const onde = and(...condicoes);

    const [linhas, total] = await Promise.all([
      this.banco
        .select({
          id: auditoria.id,
          entidade: auditoria.entidade,
          entidadeId: auditoria.entidadeId,
          acao: auditoria.acao,
          antes: auditoria.antes,
          depois: auditoria.depois,
          ip: auditoria.ip,
          criadoEm: auditoria.criadoEm,
          usuarioId: usuarios.id,
          usuarioNome: usuarios.nome,
        })
        .from(auditoria)
        .leftJoin(usuarios, eq(usuarios.id, auditoria.usuarioId))
        .where(onde)
        .orderBy(desc(auditoria.criadoEm), desc(auditoria.id))
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco.$count(auditoria, onde),
    ]);

    return {
      itens: linhas.map((l) => ({
        id: l.id,
        entidade: l.entidade,
        entidadeId: l.entidadeId,
        acao: l.acao,
        antes: l.antes,
        depois: l.depois,
        ip: l.ip,
        criadoEm: l.criadoEm.toISOString(),
        usuario: l.usuarioId ? { id: l.usuarioId, nome: l.usuarioNome! } : null,
      })),
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }
}
