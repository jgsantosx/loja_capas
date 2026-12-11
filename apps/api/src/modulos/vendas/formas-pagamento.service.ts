import { Inject, Injectable } from '@nestjs/common';
import type { AtualizarFormaPagamento, CriarFormaPagamento, FormaPagamentoDto } from '@loja/shared';
import { and, asc, eq, inArray, type SQL } from 'drizzle-orm';
import { diferencas } from '../../comum/auditoria-diff.js';
import type { Contexto } from '../../comum/contexto.js';
import { ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import { formasPagamento } from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';

type LinhaForma = typeof formasPagamento.$inferSelect;

const paraDto = (l: LinhaForma): FormaPagamentoDto => ({
  id: l.id,
  nome: l.nome,
  tipo: l.tipo,
  ativo: l.ativo,
});

/** Formas de pagamento da empresa (Dinheiro, Pix, Cartão de crédito…). */
@Injectable()
export class FormasPagamentoService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly auditoria: AuditoriaService,
  ) {}

  async listar(
    ctx: Contexto,
    filtro: { ativo?: boolean } = {},
    executor: Executor = this.banco,
  ): Promise<FormaPagamentoDto[]> {
    const c: SQL[] = [eq(formasPagamento.empresaId, ctx.empresaId)];
    if (filtro.ativo !== undefined) c.push(eq(formasPagamento.ativo, filtro.ativo));
    const linhas = await executor
      .select()
      .from(formasPagamento)
      .where(and(...c))
      .orderBy(asc(formasPagamento.criadoEm));
    return linhas.map(paraDto);
  }

  /** Formas usadas numa venda: precisam existir na empresa e estar ativas. */
  async ativas(
    executor: Executor,
    ctx: Contexto,
    ids: string[],
  ): Promise<Map<string, FormaPagamentoDto>> {
    const unicos = [...new Set(ids)];
    if (unicos.length === 0) return new Map();
    const linhas = await executor
      .select()
      .from(formasPagamento)
      .where(
        and(eq(formasPagamento.empresaId, ctx.empresaId), inArray(formasPagamento.id, unicos)),
      );
    const mapa = new Map(linhas.map((l) => [l.id, paraDto(l)]));
    if (unicos.some((id) => !mapa.has(id))) {
      throw new ErroRegraNegocio('FORMA_PAGAMENTO_INVALIDA', 'Forma de pagamento não encontrada.');
    }
    const inativa = linhas.find((l) => !l.ativo);
    if (inativa) {
      throw new ErroRegraNegocio(
        'FORMA_PAGAMENTO_INATIVA',
        `A forma de pagamento "${inativa.nome}" está desativada.`,
      );
    }
    return mapa;
  }

  async criar(ctx: Contexto, dados: CriarFormaPagamento): Promise<FormaPagamentoDto> {
    return this.banco.transaction(async (tx) => {
      const [linha] = await tx
        .insert(formasPagamento)
        .values({ empresaId: ctx.empresaId, nome: dados.nome, tipo: dados.tipo })
        .returning();
      const dto = paraDto(linha!);
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'forma_pagamento',
        entidadeId: dto.id,
        acao: 'CRIAR',
        depois: { ...dto },
      });
      return dto;
    });
  }

  async atualizar(
    ctx: Contexto,
    id: string,
    dados: AtualizarFormaPagamento,
  ): Promise<FormaPagamentoDto> {
    return this.banco.transaction(async (tx) => {
      const [atual] = await tx
        .select()
        .from(formasPagamento)
        .where(and(eq(formasPagamento.id, id), eq(formasPagamento.empresaId, ctx.empresaId)))
        .for('update');
      if (!atual) throw new ErroNaoEncontrado('Forma de pagamento');
      const [nova] =
        Object.keys(dados).length > 0
          ? await tx
              .update(formasPagamento)
              .set(dados)
              .where(eq(formasPagamento.id, id))
              .returning()
          : [atual];
      const diff = diferencas({ ...paraDto(atual) }, { ...paraDto(nova!) });
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'forma_pagamento',
          entidadeId: id,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return paraDto(nova!);
    });
  }
}
