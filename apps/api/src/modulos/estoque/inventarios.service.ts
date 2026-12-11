import { Inject, Injectable } from '@nestjs/common';
import type {
  ContarItens,
  CriarInventario,
  FiltroInventarios,
  InventarioDto,
  InventarioResumoDto,
  OrigemInventario,
  Pagina,
} from '@loja/shared';
import { and, asc, desc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import type { Contexto } from '../../comum/contexto.js';
import { ErroConflito, ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import { estoques, inventarios, inventariosItens, usuarios } from '../../db/schema/index.js';
import {
  exigirLoja,
  nomesUsuarios,
  podeVerCusto,
  proximoNumero,
  refsVariacoes,
  validarVariacoes,
} from './comum.js';
import { custoDeCentavos } from './custo.js';
import { EstoqueService } from './estoque.service.js';

const INVENTARIO_ID = sql.raw('"inventarios"."id"');

export interface ItemContado {
  variacaoId: string;
  quantidade: number;
  custoUnitario: number | null;
}

/**
 * Inventário (contagem). Aberto: guarda só o que foi contado. Finalizado: cada item contado vira
 * um ajuste para a quantidade contada, sobre o saldo daquele momento. O que não foi contado não
 * muda — dá para contar por partes (uma vitrine, uma categoria).
 */
@Injectable()
export class InventariosService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly estoque: EstoqueService,
  ) {}

  async listar(ctx: Contexto, filtro: FiltroInventarios): Promise<Pagina<InventarioResumoDto>> {
    const lojaId = exigirLoja(ctx);
    const c: SQL[] = [eq(inventarios.lojaId, lojaId)];
    if (filtro.status) c.push(eq(inventarios.status, filtro.status));
    const onde = and(...c);
    const [linhas, total] = await Promise.all([
      this.consultaResumo(this.banco)
        .where(onde)
        .orderBy(desc(inventarios.numero))
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco.$count(inventarios, onde),
    ]);
    return {
      itens: linhas.map((l) => this.paraResumo(l)),
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  async obter(ctx: Contexto, id: string, executor: Executor = this.banco): Promise<InventarioDto> {
    const lojaId = exigirLoja(ctx);
    const [l] = await this.consultaResumo(executor).where(
      and(eq(inventarios.id, id), eq(inventarios.lojaId, lojaId)),
    );
    if (!l) throw new ErroNaoEncontrado('Inventário');
    const itens = await executor
      .select({
        variacaoId: inventariosItens.variacaoId,
        quantidadeContada: inventariosItens.quantidadeContada,
        custoUnitario: inventariosItens.custoUnitario,
        quantidadeSistema: inventariosItens.quantidadeSistema,
        saldoAtual: estoques.quantidade,
      })
      .from(inventariosItens)
      .leftJoin(
        estoques,
        and(eq(estoques.variacaoId, inventariosItens.variacaoId), eq(estoques.lojaId, lojaId)),
      )
      .where(eq(inventariosItens.inventarioId, id))
      .orderBy(asc(inventariosItens.atualizadoEm));
    const refs = await refsVariacoes(
      executor,
      ctx.empresaId,
      itens.map((i) => i.variacaoId),
    );
    const pessoas = await nomesUsuarios(executor, [l.finalizadoPor]);
    const verCusto = podeVerCusto(ctx);
    const dtoItens = itens
      .map((i) => {
        const sistema =
          l.status === 'FINALIZADO' ? (i.quantidadeSistema ?? 0) : (i.saldoAtual ?? 0);
        return {
          variacao: refs.get(i.variacaoId)!,
          quantidadeContada: i.quantidadeContada,
          quantidadeSistema: sistema,
          diferenca: i.quantidadeContada - sistema,
          custoUnitario: verCusto ? i.custoUnitario : null,
        };
      })
      .sort((a, b) => a.variacao.descricao.localeCompare(b.variacao.descricao, 'pt-BR'));
    return {
      ...this.paraResumo(l),
      itens: dtoItens,
      itensComDiferenca: dtoItens.filter((i) => i.diferenca !== 0).length,
      finalizadoPor: l.finalizadoPor ? pessoas.get(l.finalizadoPor)! : null,
    };
  }

  async criar(ctx: Contexto, dados: CriarInventario): Promise<InventarioDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      const { id } = await this.inserir(tx, ctx, lojaId, dados.descricao, 'MANUAL');
      return this.obter(ctx, id, tx);
    });
  }

  /** Lança contagens. SOMAR acumula (cada leitura do código de barras soma 1, por exemplo). */
  async contar(ctx: Contexto, id: string, dados: ContarItens): Promise<InventarioDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      await this.travarAberto(tx, id, lojaId);
      await validarVariacoes(
        tx,
        ctx.empresaId,
        dados.itens.map((i) => i.variacaoId),
        false,
      );
      await this.gravarContagens(
        tx,
        id,
        dados.itens.map((i) => ({
          variacaoId: i.variacaoId,
          quantidade: i.quantidade,
          custoUnitario: i.custoUnitario ?? null,
        })),
        dados.modo,
      );
      return this.obter(ctx, id, tx);
    });
  }

  async removerItem(ctx: Contexto, id: string, variacaoId: string): Promise<InventarioDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      await this.travarAberto(tx, id, lojaId);
      await tx
        .delete(inventariosItens)
        .where(
          and(eq(inventariosItens.inventarioId, id), eq(inventariosItens.variacaoId, variacaoId)),
        );
      return this.obter(ctx, id, tx);
    });
  }

  async finalizar(ctx: Contexto, id: string): Promise<InventarioDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      await this.travarAberto(tx, id, lojaId);
      await this.aplicar(tx, ctx, lojaId, id);
      return this.obter(ctx, id, tx);
    });
  }

  async cancelar(ctx: Contexto, id: string): Promise<InventarioDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      await this.travarAberto(tx, id, lojaId);
      await tx
        .update(inventarios)
        .set({ status: 'CANCELADO', canceladoPor: ctx.usuarioId, canceladoEm: new Date() })
        .where(eq(inventarios.id, id));
      return this.obter(ctx, id, tx);
    });
  }

  /**
   * Inventário já finalizado, dentro da transação de quem chama (importação de planilha): as
   * quantidades viram o saldo. Reimportar a mesma planilha não muda nada.
   */
  async registrarContagem(
    tx: Executor,
    ctx: Contexto,
    descricao: string,
    itens: ItemContado[],
  ): Promise<{ id: string; numero: number }> {
    const lojaId = exigirLoja(ctx);
    const inv = await this.inserir(tx, ctx, lojaId, descricao, 'IMPORTACAO');
    await this.gravarContagens(tx, inv.id, itens, 'DEFINIR');
    await this.aplicar(tx, ctx, lojaId, inv.id);
    return inv;
  }

  /* ── Auxiliares ──────────────────────────────────────────────────────── */

  private async inserir(
    tx: Executor,
    ctx: Contexto,
    lojaId: string,
    descricao: string | null,
    origem: OrigemInventario,
  ): Promise<{ id: string; numero: number }> {
    const numero = await proximoNumero(tx, lojaId, 'INVENTARIO');
    const [inv] = await tx
      .insert(inventarios)
      .values({
        empresaId: ctx.empresaId,
        lojaId,
        numero,
        descricao,
        origem,
        criadoPor: ctx.usuarioId,
      })
      .returning({ id: inventarios.id, numero: inventarios.numero });
    return inv!;
  }

  private async gravarContagens(
    tx: Executor,
    id: string,
    itens: ItemContado[],
    modo: ContarItens['modo'],
  ) {
    await tx
      .insert(inventariosItens)
      .values(
        itens.map((i) => ({
          inventarioId: id,
          variacaoId: i.variacaoId,
          quantidadeContada: i.quantidade,
          custoUnitario: i.custoUnitario,
        })),
      )
      .onConflictDoUpdate({
        target: [inventariosItens.inventarioId, inventariosItens.variacaoId],
        set: {
          quantidadeContada:
            modo === 'SOMAR'
              ? sql`${inventariosItens.quantidadeContada} + excluded.quantidade_contada`
              : sql`excluded.quantidade_contada`,
          // Custo em branco numa nova contagem mantém o que já estava.
          custoUnitario: sql`coalesce(excluded.custo_unitario, ${inventariosItens.custoUnitario})`,
          atualizadoEm: sql`now()`,
        },
      });
    const [estourou] = await tx
      .select({ id: inventariosItens.variacaoId })
      .from(inventariosItens)
      .where(
        and(
          eq(inventariosItens.inventarioId, id),
          inArray(
            inventariosItens.variacaoId,
            itens.map((i) => i.variacaoId),
          ),
          sql`${inventariosItens.quantidadeContada} > 100000`,
        ),
      );
    if (estourou) {
      throw new ErroRegraNegocio('QUANTIDADE_ALTA', 'A quantidade contada passou de 100.000.');
    }
  }

  /** Ajusta cada item contado ao saldo do momento e marca o inventário como finalizado. */
  private async aplicar(tx: Executor, ctx: Contexto, lojaId: string, id: string) {
    const itens = await tx
      .select()
      .from(inventariosItens)
      .where(eq(inventariosItens.inventarioId, id));
    if (itens.length === 0) {
      throw new ErroRegraNegocio('INVENTARIO_VAZIO', 'Conte ao menos um item antes de finalizar.');
    }
    const resultado = await this.estoque.movimentar(tx, ctx, {
      lojaId,
      tipo: 'AJUSTE',
      origemTipo: 'INVENTARIO',
      origemId: id,
      itens: itens.map((i) => ({
        variacaoId: i.variacaoId,
        saldoFinal: i.quantidadeContada,
        custoUnitario: i.custoUnitario === null ? null : custoDeCentavos(i.custoUnitario),
        efeitoCusto: 'MEDIA',
      })),
    });
    // Guarda o saldo do sistema na hora do ajuste (o "antes" do relatório de diferenças).
    for (let i = 0; i < resultado.length; i += 5000) {
      const valores = sql.join(
        resultado
          .slice(i, i + 5000)
          .map((r) => sql`(${r.variacaoId}::uuid, ${r.saldoAnterior}::int)`),
        sql`, `,
      );
      await tx.execute(sql`
        update inventarios_itens i set quantidade_sistema = v.saldo
          from (values ${valores}) as v(variacao_id, saldo)
         where i.inventario_id = ${id} and i.variacao_id = v.variacao_id`);
    }
    await tx
      .update(inventarios)
      .set({ status: 'FINALIZADO', finalizadoPor: ctx.usuarioId, finalizadoEm: new Date() })
      .where(eq(inventarios.id, id));
  }

  private async travarAberto(tx: Executor, id: string, lojaId: string) {
    const [inv] = await tx
      .select({ status: inventarios.status, numero: inventarios.numero })
      .from(inventarios)
      .where(and(eq(inventarios.id, id), eq(inventarios.lojaId, lojaId)))
      .for('update');
    if (!inv) throw new ErroNaoEncontrado('Inventário');
    if (inv.status !== 'ABERTO') {
      throw new ErroConflito(
        `O inventário ${inv.numero} já foi ${inv.status === 'FINALIZADO' ? 'finalizado' : 'cancelado'}.`,
        'INVENTARIO_ENCERRADO',
      );
    }
  }

  private consultaResumo(executor: Executor) {
    return executor
      .select({
        id: inventarios.id,
        numero: inventarios.numero,
        descricao: inventarios.descricao,
        origem: inventarios.origem,
        status: inventarios.status,
        criadoPorId: usuarios.id,
        criadoPorNome: usuarios.nome,
        criadoEm: inventarios.criadoEm,
        finalizadoPor: inventarios.finalizadoPor,
        finalizadoEm: inventarios.finalizadoEm,
        quantidadeItens: sql<number>`(select count(*)::int from inventarios_itens i where i.inventario_id = ${INVENTARIO_ID})`,
      })
      .from(inventarios)
      .innerJoin(usuarios, eq(usuarios.id, inventarios.criadoPor))
      .$dynamic();
  }

  private paraResumo(
    l: Awaited<ReturnType<ReturnType<InventariosService['consultaResumo']>['execute']>>[number],
  ): InventarioResumoDto {
    return {
      id: l.id,
      numero: l.numero,
      descricao: l.descricao,
      origem: l.origem,
      status: l.status,
      quantidadeItens: l.quantidadeItens,
      criadoPor: { id: l.criadoPorId, nome: l.criadoPorNome },
      criadoEm: l.criadoEm.toISOString(),
      finalizadoEm: l.finalizadoEm?.toISOString() ?? null,
    };
  }
}
