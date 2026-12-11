import { Inject, Injectable } from '@nestjs/common';
import type {
  CancelarDocumento,
  CriarSaida,
  FiltroDocumentos,
  Pagina,
  SaidaDto,
  SaidaResumoDto,
} from '@loja/shared';
import { and, asc, desc, eq, type SQL, sql } from 'drizzle-orm';
import type { Contexto } from '../../comum/contexto.js';
import { ErroConflito, ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import {
  fornecedores,
  movimentacoes,
  saidas,
  saidasItens,
  usuarios,
} from '../../db/schema/index.js';
import {
  exigirLoja,
  nomesUsuarios,
  podeVerCusto,
  proximoNumero,
  refsVariacoes,
  validarVariacoes,
} from './comum.js';
import { custoDoBanco, custoParaNumero } from './custo.js';
import { EstoqueService } from './estoque.service.js';

const SAIDA_ID = sql.raw('"saidas"."id"');
const nomeFornecedor = sql<string>`coalesce(${fornecedores.nomeFantasia}, ${fornecedores.razaoSocial})`;

/**
 * Saída que não é venda: avaria, perda, uso interno, brinde, devolução ao fornecedor.
 * Os itens saem pelo custo médio do momento (regra C2), gravado na movimentação.
 */
@Injectable()
export class SaidasService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly estoque: EstoqueService,
  ) {}

  async listar(ctx: Contexto, filtro: FiltroDocumentos): Promise<Pagina<SaidaResumoDto>> {
    const lojaId = exigirLoja(ctx);
    const c: SQL[] = [eq(saidas.lojaId, lojaId)];
    if (filtro.status) c.push(eq(saidas.status, filtro.status));
    if (filtro.motivo) c.push(eq(saidas.motivo, filtro.motivo));
    if (filtro.fornecedorId) c.push(eq(saidas.fornecedorId, filtro.fornecedorId));
    if (filtro.variacaoId) {
      c.push(sql`exists (select 1 from saidas_itens i
        where i.saida_id = ${SAIDA_ID} and i.variacao_id = ${filtro.variacaoId})`);
    }
    const onde = and(...c);
    const [linhas, total] = await Promise.all([
      this.consultaResumo(this.banco)
        .where(onde)
        .orderBy(desc(saidas.numero))
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco.$count(saidas, onde),
    ]);
    return {
      itens: linhas.map((l) => this.paraResumo(l)),
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  async obter(ctx: Contexto, id: string, executor: Executor = this.banco): Promise<SaidaDto> {
    const lojaId = exigirLoja(ctx);
    const [l] = await this.consultaResumo(executor).where(
      and(eq(saidas.id, id), eq(saidas.lojaId, lojaId)),
    );
    if (!l) throw new ErroNaoEncontrado('Saída');
    const itens = await executor
      .select({
        id: saidasItens.id,
        variacaoId: saidasItens.variacaoId,
        quantidade: saidasItens.quantidade,
        custoUnitario: movimentacoes.custoUnitario,
        autorizadoPor: movimentacoes.autorizadoPor,
      })
      .from(saidasItens)
      .innerJoin(
        movimentacoes,
        and(eq(movimentacoes.origemItemId, saidasItens.id), eq(movimentacoes.tipo, 'SAIDA')),
      )
      .where(eq(saidasItens.saidaId, id))
      .orderBy(asc(saidasItens.id));
    const refs = await refsVariacoes(
      executor,
      ctx.empresaId,
      itens.map((i) => i.variacaoId),
    );
    const autorizou = itens.find((i) => i.autorizadoPor)?.autorizadoPor ?? null;
    const pessoas = await nomesUsuarios(executor, [l.canceladoPor, autorizou]);
    const verCusto = podeVerCusto(ctx);
    return {
      ...this.paraResumo(l),
      observacao: l.observacao,
      itens: itens.map((i) => ({
        id: i.id,
        variacao: refs.get(i.variacaoId)!,
        quantidade: i.quantidade,
        custoUnitario: verCusto ? custoParaNumero(custoDoBanco(i.custoUnitario)) : null,
      })),
      autorizadoPor: autorizou ? pessoas.get(autorizou)! : null,
      cancelamento: l.canceladoPor
        ? {
            por: pessoas.get(l.canceladoPor)!,
            em: l.canceladoEm!.toISOString(),
            motivo: l.motivoCancelamento!,
          }
        : null,
    };
  }

  async criar(ctx: Contexto, dados: CriarSaida): Promise<SaidaDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      if (dados.fornecedorId) await this.exigirFornecedor(tx, ctx, dados.fornecedorId);
      // Itens inativos podem sair (ex.: baixar o que sobrou de um produto descontinuado).
      await validarVariacoes(
        tx,
        ctx.empresaId,
        dados.itens.map((i) => i.variacaoId),
        false,
      );
      const numero = await proximoNumero(tx, lojaId, 'SAIDA');
      const [saida] = await tx
        .insert(saidas)
        .values({
          empresaId: ctx.empresaId,
          lojaId,
          numero,
          motivo: dados.motivo,
          fornecedorId: dados.fornecedorId,
          observacao: dados.observacao,
          criadoPor: ctx.usuarioId,
        })
        .returning({ id: saidas.id });
      const itens = await tx
        .insert(saidasItens)
        .values(
          dados.itens.map((i) => ({
            saidaId: saida!.id,
            variacaoId: i.variacaoId,
            quantidade: i.quantidade,
          })),
        )
        .returning({ id: saidasItens.id, variacaoId: saidasItens.variacaoId });
      const itemPorVariacao = new Map(itens.map((i) => [i.variacaoId, i.id]));
      await this.estoque.movimentar(tx, ctx, {
        lojaId,
        tipo: 'SAIDA',
        origemTipo: 'SAIDA',
        origemId: saida!.id,
        autorizarNegativo: dados.autorizarNegativo,
        itens: dados.itens.map((i) => ({
          variacaoId: i.variacaoId,
          quantidade: -i.quantidade,
          efeitoCusto: 'NENHUM',
          origemItemId: itemPorVariacao.get(i.variacaoId)!,
        })),
      });
      return this.obter(ctx, saida!.id, tx);
    });
  }

  /** Cancela a saída: os itens voltam ao estoque pelo custo com que saíram. */
  async cancelar(ctx: Contexto, id: string, dados: CancelarDocumento): Promise<SaidaDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      const [atual] = await tx
        .select({ status: saidas.status, numero: saidas.numero })
        .from(saidas)
        .where(and(eq(saidas.id, id), eq(saidas.lojaId, lojaId)))
        .for('update');
      if (!atual) throw new ErroNaoEncontrado('Saída');
      if (atual.status === 'CANCELADA') {
        throw new ErroConflito(`A saída ${atual.numero} já foi cancelada.`, 'JA_CANCELADA');
      }
      const originais = await tx
        .select()
        .from(movimentacoes)
        .where(
          and(
            eq(movimentacoes.origemTipo, 'SAIDA'),
            eq(movimentacoes.origemId, id),
            eq(movimentacoes.tipo, 'SAIDA'),
          ),
        );
      await this.estoque.movimentar(tx, ctx, {
        lojaId,
        tipo: 'ESTORNO',
        origemTipo: 'SAIDA',
        origemId: id,
        itens: originais.map((m) => ({
          variacaoId: m.variacaoId,
          quantidade: -m.quantidade,
          custoUnitario: custoDoBanco(m.custoUnitario),
          efeitoCusto: 'MEDIA',
          origemItemId: m.origemItemId,
          estornaId: m.id,
        })),
      });
      await tx
        .update(saidas)
        .set({
          status: 'CANCELADA',
          canceladoPor: ctx.usuarioId,
          canceladoEm: new Date(),
          motivoCancelamento: dados.motivo,
        })
        .where(eq(saidas.id, id));
      return this.obter(ctx, id, tx);
    });
  }

  private async exigirFornecedor(tx: Executor, ctx: Contexto, id: string) {
    const [f] = await tx
      .select({ id: fornecedores.id })
      .from(fornecedores)
      .where(and(eq(fornecedores.id, id), eq(fornecedores.empresaId, ctx.empresaId)));
    if (!f) throw new ErroRegraNegocio('FORNECEDOR_INVALIDO', 'Fornecedor não encontrado.');
  }

  private consultaResumo(executor: Executor) {
    return executor
      .select({
        id: saidas.id,
        numero: saidas.numero,
        status: saidas.status,
        motivo: saidas.motivo,
        fornecedorId: fornecedores.id,
        fornecedorNome: nomeFornecedor,
        observacao: saidas.observacao,
        criadoPorId: usuarios.id,
        criadoPorNome: usuarios.nome,
        criadoEm: saidas.criadoEm,
        canceladoPor: saidas.canceladoPor,
        canceladoEm: saidas.canceladoEm,
        motivoCancelamento: saidas.motivoCancelamento,
        quantidadeItens: sql<number>`(select count(*)::int from saidas_itens i where i.saida_id = ${SAIDA_ID})`,
        quantidadeUnidades: sql<number>`(select coalesce(sum(i.quantidade), 0)::int from saidas_itens i where i.saida_id = ${SAIDA_ID})`,
      })
      .from(saidas)
      .innerJoin(usuarios, eq(usuarios.id, saidas.criadoPor))
      .leftJoin(fornecedores, eq(fornecedores.id, saidas.fornecedorId))
      .$dynamic();
  }

  private paraResumo(
    l: Awaited<ReturnType<ReturnType<SaidasService['consultaResumo']>['execute']>>[number],
  ): SaidaResumoDto {
    return {
      id: l.id,
      numero: l.numero,
      status: l.status,
      motivo: l.motivo,
      fornecedor: l.fornecedorId ? { id: l.fornecedorId, nome: l.fornecedorNome } : null,
      quantidadeItens: l.quantidadeItens,
      quantidadeUnidades: l.quantidadeUnidades,
      criadoPor: { id: l.criadoPorId, nome: l.criadoPorNome },
      criadoEm: l.criadoEm.toISOString(),
    };
  }
}
