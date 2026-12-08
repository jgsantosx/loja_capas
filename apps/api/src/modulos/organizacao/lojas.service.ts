import { Inject, Injectable } from '@nestjs/common';
import type { AtualizarLoja, CriarLoja, LojaDto, Papel } from '@loja/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { diferencas } from '../../comum/auditoria-diff.js';
import type { Contexto } from '../../comum/contexto.js';
import { ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import { lojas, usuariosLojas } from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';

type LinhaLoja = typeof lojas.$inferSelect;

function paraDto(l: LinhaLoja): LojaDto {
  return { id: l.id, nome: l.nome, codigo: l.codigo, ativo: l.ativo };
}

@Injectable()
export class LojasService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Quem gerencia lojas vê todas (inclusive inativas); os demais, só as que podem operar. */
  async listar(ctx: Contexto): Promise<LojaDto[]> {
    if (ctx.permissoes.has('lojas.gerenciar')) {
      const linhas = await this.banco
        .select()
        .from(lojas)
        .where(eq(lojas.empresaId, ctx.empresaId))
        .orderBy(asc(lojas.nome));
      return linhas.map(paraDto);
    }
    const acessiveis = await this.acessiveis(this.banco, {
      id: ctx.usuarioId,
      empresaId: ctx.empresaId,
      papel: ctx.papel,
    });
    return acessiveis.map(paraDto);
  }

  /** Lojas ativas em que o usuário pode operar. Administrador: todas as da empresa. */
  async acessiveis(
    executor: Executor,
    usuario: { id: string; empresaId: string; papel: Papel },
  ): Promise<LinhaLoja[]> {
    const ativasDaEmpresa = and(eq(lojas.empresaId, usuario.empresaId), eq(lojas.ativo, true));
    if (usuario.papel === 'ADMIN') {
      return executor.select().from(lojas).where(ativasDaEmpresa).orderBy(asc(lojas.nome));
    }
    const linhas = await executor
      .select({ loja: lojas })
      .from(lojas)
      .innerJoin(
        usuariosLojas,
        and(eq(usuariosLojas.lojaId, lojas.id), eq(usuariosLojas.usuarioId, usuario.id)),
      )
      .where(ativasDaEmpresa)
      .orderBy(asc(lojas.nome));
    return linhas.map((l) => l.loja);
  }

  /** Garante que todas as lojas existem, são da empresa e estão ativas. */
  async validarIds(executor: Executor, empresaId: string, ids: string[]): Promise<void> {
    const unicos = [...new Set(ids)];
    if (unicos.length === 0) return;
    const encontradas = await executor
      .select({ id: lojas.id })
      .from(lojas)
      .where(and(eq(lojas.empresaId, empresaId), eq(lojas.ativo, true), inArray(lojas.id, unicos)));
    if (encontradas.length !== unicos.length) {
      const validas = new Set(encontradas.map((l) => l.id));
      throw new ErroRegraNegocio('LOJA_INVALIDA', 'Loja inexistente ou inativa.', {
        lojaIds: unicos.filter((id) => !validas.has(id)),
      });
    }
  }

  async criar(ctx: Contexto, dados: CriarLoja): Promise<LojaDto> {
    return this.banco.transaction(async (tx) => {
      const [loja] = await tx
        .insert(lojas)
        .values({ empresaId: ctx.empresaId, nome: dados.nome, codigo: dados.codigo })
        .returning();
      const dto = paraDto(loja!);
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'loja',
        entidadeId: dto.id,
        acao: 'CRIAR',
        depois: { ...dto },
      });
      return dto;
    });
  }

  async atualizar(ctx: Contexto, id: string, dados: AtualizarLoja): Promise<LojaDto> {
    return this.banco.transaction(async (tx) => {
      // Ao inativar, trava todas as lojas da empresa (sempre na mesma ordem, evitando deadlock)
      // para que duas inativações simultâneas não deixem a empresa sem loja ativa (A7).
      const inativando = dados.ativo === false;
      const travadas = await tx
        .select()
        .from(lojas)
        .where(
          inativando
            ? eq(lojas.empresaId, ctx.empresaId)
            : and(eq(lojas.id, id), eq(lojas.empresaId, ctx.empresaId)),
        )
        .orderBy(asc(lojas.id))
        .for('update');
      const atual = travadas.find((l) => l.id === id);
      if (!atual) throw new ErroNaoEncontrado('Loja');

      if (inativando && atual.ativo && !travadas.some((l) => l.id !== id && l.ativo)) {
        throw new ErroRegraNegocio(
          'ULTIMA_LOJA_ATIVA',
          'Não é possível inativar a única loja ativa da empresa.',
        );
      }

      const [atualizada] = await tx.update(lojas).set(dados).where(eq(lojas.id, id)).returning();
      const dto = paraDto(atualizada!);
      const diff = diferencas(paraDto(atual) as unknown as Record<string, unknown>, { ...dto });
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'loja',
          entidadeId: id,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return dto;
    });
  }
}
