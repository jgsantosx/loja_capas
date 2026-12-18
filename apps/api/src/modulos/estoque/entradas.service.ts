import { Inject, Injectable } from '@nestjs/common';
import type {
  CancelarDocumento,
  CriarEntrada,
  EntradaDto,
  EntradaResumoDto,
  FiltroDocumentos,
  Pagina,
} from '@loja/shared';
import { and, asc, desc, eq, type SQL, sql } from 'drizzle-orm';
import type { Contexto } from '../../comum/contexto.js';
import { ErroConflito, ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import {
  entradas,
  entradasItens,
  fornecedores,
  movimentacoes,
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
import { custoDeCentavos, custoDoBanco } from './custo.js';
import { EstoqueService } from './estoque.service.js';

/** Referência qualificada para subconsultas (o Drizzle omite a tabela em consultas simples). */
const ENTRADA_ID = sql.raw('"entradas"."id"');
const nomeFornecedor = sql<string>`coalesce(${fornecedores.nomeFantasia}, ${fornecedores.razaoSocial})`;

/** Entrada de mercadoria (compra, nota do fornecedor). Confirmada ao gravar; só se cancela (E7). */
@Injectable()
export class EntradasService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly estoque: EstoqueService,
  ) {}

  async listar(ctx: Contexto, filtro: FiltroDocumentos): Promise<Pagina<EntradaResumoDto>> {
    const lojaId = exigirLoja(ctx);
    const c: SQL[] = [eq(entradas.lojaId, lojaId)];
    if (filtro.status) c.push(eq(entradas.status, filtro.status));
    if (filtro.fornecedorId) c.push(eq(entradas.fornecedorId, filtro.fornecedorId));
    if (filtro.variacaoId) {
      c.push(sql`exists (select 1 from entradas_itens i
        where i.entrada_id = ${ENTRADA_ID} and i.variacao_id = ${filtro.variacaoId})`);
    }
    const onde = and(...c);
    const [linhas, total] = await Promise.all([
      this.consultaResumo(this.banco)
        .where(onde)
        .orderBy(desc(entradas.numero))
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco.$count(entradas, onde),
    ]);
    const verCusto = podeVerCusto(ctx);
    return {
      itens: linhas.map((l) => this.paraResumo(l, verCusto)),
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  async obter(ctx: Contexto, id: string, executor: Executor = this.banco): Promise<EntradaDto> {
    const lojaId = exigirLoja(ctx);
    const [l] = await this.consultaResumo(executor).where(
      and(eq(entradas.id, id), eq(entradas.lojaId, lojaId)),
    );
    if (!l) throw new ErroNaoEncontrado('Entrada');
    const itens = await executor
      .select()
      .from(entradasItens)
      .where(eq(entradasItens.entradaId, id))
      .orderBy(asc(entradasItens.id));
    const refs = await refsVariacoes(
      executor,
      ctx.empresaId,
      itens.map((i) => i.variacaoId),
    );
    const pessoas = await nomesUsuarios(executor, [l.canceladoPor]);
    // O vendedor consulta a entrada (atalho das etiquetas), mas não vê o custo da compra.
    const verCusto = podeVerCusto(ctx);
    return {
      ...this.paraResumo(l, verCusto),
      observacao: l.observacao,
      itens: itens.map((i) => ({
        id: i.id,
        variacao: refs.get(i.variacaoId)!,
        quantidade: i.quantidade,
        custoUnitario: verCusto ? i.custoUnitario : null,
        total: verCusto ? i.quantidade * i.custoUnitario : null,
      })),
      cancelamento: l.canceladoPor
        ? {
            por: pessoas.get(l.canceladoPor)!,
            em: l.canceladoEm!.toISOString(),
            motivo: l.motivoCancelamento!,
          }
        : null,
    };
  }

  async criar(ctx: Contexto, dados: CriarEntrada): Promise<EntradaDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      if (dados.fornecedorId) await this.exigirFornecedor(tx, ctx, dados.fornecedorId);
      await validarVariacoes(
        tx,
        ctx.empresaId,
        dados.itens.map((i) => i.variacaoId),
        true,
      );
      const numero = await proximoNumero(tx, lojaId, 'ENTRADA');
      const [entrada] = await tx
        .insert(entradas)
        .values({
          empresaId: ctx.empresaId,
          lojaId,
          numero,
          fornecedorId: dados.fornecedorId,
          numeroNf: dados.numeroNf,
          dataDocumento: dados.dataDocumento,
          observacao: dados.observacao,
          criadoPor: ctx.usuarioId,
        })
        .returning({ id: entradas.id });
      const itens = await tx
        .insert(entradasItens)
        .values(
          dados.itens.map((i) => ({
            entradaId: entrada!.id,
            variacaoId: i.variacaoId,
            quantidade: i.quantidade,
            custoUnitario: i.custoUnitario,
          })),
        )
        .returning({ id: entradasItens.id, variacaoId: entradasItens.variacaoId });
      const itemPorVariacao = new Map(itens.map((i) => [i.variacaoId, i.id]));
      await this.estoque.movimentar(tx, ctx, {
        lojaId,
        tipo: 'ENTRADA',
        origemTipo: 'ENTRADA',
        origemId: entrada!.id,
        itens: dados.itens.map((i) => ({
          variacaoId: i.variacaoId,
          quantidade: i.quantidade,
          custoUnitario: custoDeCentavos(i.custoUnitario),
          efeitoCusto: 'MEDIA',
          origemItemId: itemPorVariacao.get(i.variacaoId)!,
        })),
      });
      return this.obter(ctx, entrada!.id, tx);
    });
  }

  /**
   * Cancela a entrada: cada item sai do estoque por um estorno ligado à movimentação original,
   * desfazendo o efeito no custo médio. Se parte já foi vendida, o saldo ficaria negativo — aí
   * só com autorização.
   */
  async cancelar(ctx: Contexto, id: string, dados: CancelarDocumento): Promise<EntradaDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      const [atual] = await tx
        .select({ status: entradas.status, numero: entradas.numero })
        .from(entradas)
        .where(and(eq(entradas.id, id), eq(entradas.lojaId, lojaId)))
        .for('update');
      if (!atual) throw new ErroNaoEncontrado('Entrada');
      if (atual.status === 'CANCELADA') {
        throw new ErroConflito(`A entrada ${atual.numero} já foi cancelada.`, 'JA_CANCELADA');
      }
      const originais = await tx
        .select()
        .from(movimentacoes)
        .where(
          and(
            eq(movimentacoes.origemTipo, 'ENTRADA'),
            eq(movimentacoes.origemId, id),
            eq(movimentacoes.tipo, 'ENTRADA'),
          ),
        );
      await this.estoque.movimentar(tx, ctx, {
        lojaId,
        tipo: 'ESTORNO',
        origemTipo: 'ENTRADA',
        origemId: id,
        autorizarNegativo: dados.autorizarNegativo,
        itens: originais.map((m) => ({
          variacaoId: m.variacaoId,
          quantidade: -m.quantidade,
          custoUnitario: custoDoBanco(m.custoUnitario),
          efeitoCusto: 'REMOVER',
          origemItemId: m.origemItemId,
          estornaId: m.id,
        })),
      });
      await tx
        .update(entradas)
        .set({
          status: 'CANCELADA',
          canceladoPor: ctx.usuarioId,
          canceladoEm: new Date(),
          motivoCancelamento: dados.motivo,
        })
        .where(eq(entradas.id, id));
      return this.obter(ctx, id, tx);
    });
  }

  private async exigirFornecedor(tx: Executor, ctx: Contexto, id: string) {
    const [f] = await tx
      .select({ ativo: fornecedores.ativo })
      .from(fornecedores)
      .where(and(eq(fornecedores.id, id), eq(fornecedores.empresaId, ctx.empresaId)));
    if (!f) throw new ErroRegraNegocio('FORNECEDOR_INVALIDO', 'Fornecedor não encontrado.');
    if (!f.ativo) throw new ErroRegraNegocio('FORNECEDOR_INATIVO', 'O fornecedor está inativo.');
  }

  private consultaResumo(executor: Executor) {
    return executor
      .select({
        id: entradas.id,
        numero: entradas.numero,
        status: entradas.status,
        fornecedorId: fornecedores.id,
        fornecedorNome: nomeFornecedor,
        numeroNf: entradas.numeroNf,
        dataDocumento: entradas.dataDocumento,
        observacao: entradas.observacao,
        criadoPorId: usuarios.id,
        criadoPorNome: usuarios.nome,
        criadoEm: entradas.criadoEm,
        canceladoPor: entradas.canceladoPor,
        canceladoEm: entradas.canceladoEm,
        motivoCancelamento: entradas.motivoCancelamento,
        quantidadeItens: sql<number>`(select count(*)::int from entradas_itens i where i.entrada_id = ${ENTRADA_ID})`,
        quantidadeUnidades: sql<number>`(select coalesce(sum(i.quantidade), 0)::int from entradas_itens i where i.entrada_id = ${ENTRADA_ID})`,
        valorTotal: sql<number>`(select coalesce(sum(i.quantidade::bigint * i.custo_unitario), 0)::bigint from entradas_itens i where i.entrada_id = ${ENTRADA_ID})`,
      })
      .from(entradas)
      .innerJoin(usuarios, eq(usuarios.id, entradas.criadoPor))
      .leftJoin(fornecedores, eq(fornecedores.id, entradas.fornecedorId))
      .$dynamic();
  }

  private paraResumo(
    l: Awaited<ReturnType<ReturnType<EntradasService['consultaResumo']>['execute']>>[number],
    verCusto: boolean,
  ): EntradaResumoDto {
    return {
      id: l.id,
      numero: l.numero,
      status: l.status,
      fornecedor: l.fornecedorId ? { id: l.fornecedorId, nome: l.fornecedorNome } : null,
      numeroNf: l.numeroNf,
      dataDocumento: l.dataDocumento,
      quantidadeItens: l.quantidadeItens,
      quantidadeUnidades: l.quantidadeUnidades,
      valorTotal: verCusto ? Number(l.valorTotal) : null,
      criadoPor: { id: l.criadoPorId, nome: l.criadoPorNome },
      criadoEm: l.criadoEm.toISOString(),
    };
  }
}
