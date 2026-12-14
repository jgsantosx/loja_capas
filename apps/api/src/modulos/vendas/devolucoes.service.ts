import { Inject, Injectable } from '@nestjs/common';
import {
  type CancelarDocumento,
  type CriarDevolucao,
  type DevolucaoDto,
  type DevolucaoResumoDto,
  type FiltroDevolucoes,
  formatarPreco,
  type ListaDevolucoesDto,
  type ValeTrocaDto,
  valorDaDevolucao,
} from '@loja/shared';
import { and, asc, desc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import type { Contexto } from '../../comum/contexto.js';
import { ErroConflito, ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import {
  devolucoes,
  devolucoesItens,
  formasPagamento,
  movimentacoes,
  usuarios,
  vendas,
  vendasItens,
  vendasVales,
} from '../../db/schema/index.js';
import {
  exigirLoja,
  nomesUsuarios,
  podeVerCusto,
  proximoNumero,
  refsVariacoes,
} from '../estoque/comum.js';
import { centavosDoCusto, custoDoBanco, custoParaNumero } from '../estoque/custo.js';
import { EstoqueService } from '../estoque/estoque.service.js';
import { EmpresaService } from '../organizacao/empresa.service.js';
import { AutorizacoesService, erroAutorizacaoNecessaria } from './autorizacoes.service.js';
import { FormasPagamentoService } from './formas-pagamento.service.js';

const DEVOLUCAO_ID = sql.raw('"devolucoes"."id"');

/** Quanto do vale já pagou vendas que continuam valendo (a venda cancelada devolve o valor). */
const USADO_DO_VALE = sql<number>`(select coalesce(sum(vv.valor), 0)::int
  from vendas_vales vv join vendas v on v.id = vv.venda_id
  where vv.devolucao_id = ${DEVOLUCAO_ID} and v.status = 'FINALIZADA')`;

/** Desfaz a transação quando outra requisição com a mesma chave gravou a devolução antes. */
class DevolucaoJaGravada extends Error {}

/**
 * Trocas e devoluções (regras D1–D8). A devolução desfaz parte de uma venda: os itens voltam
 * ao estoque pelo custo com que saíram (ou ficam como perda, se vieram com defeito) e o valor
 * volta ao cliente em vale-troca ou em dinheiro — tudo numa transação.
 */
@Injectable()
export class DevolucoesService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly estoque: EstoqueService,
    private readonly empresa: EmpresaService,
    private readonly formas: FormasPagamentoService,
    private readonly autorizacoes: AutorizacoesService,
  ) {}

  /* ── Registro ────────────────────────────────────────────────────────── */

  async criar(ctx: Contexto, dados: CriarDevolucao): Promise<DevolucaoDto> {
    exigirLoja(ctx);
    const anterior = await this.porChave(ctx, dados.chaveIdempotencia);
    if (anterior) return anterior;
    try {
      return await this.banco.transaction((tx) => this.gravar(tx, ctx, dados));
    } catch (e) {
      if (e instanceof DevolucaoJaGravada) {
        return (await this.porChave(ctx, dados.chaveIdempotencia))!;
      }
      throw e;
    }
  }

  private async gravar(tx: Executor, ctx: Contexto, dados: CriarDevolucao): Promise<DevolucaoDto> {
    const lojaId = exigirLoja(ctx);
    // Trava a venda: devoluções da mesma venda e o cancelamento dela vão um de cada vez (D1).
    const [venda] = await tx
      .select({ id: vendas.id, numero: vendas.numero, status: vendas.status })
      .from(vendas)
      .where(and(eq(vendas.id, dados.vendaId), eq(vendas.lojaId, lojaId)))
      .for('update');
    if (!venda) throw new ErroNaoEncontrado('Venda');
    // Com a venda travada, o mesmo pedido que chegou antes (clique duplo) já terminou.
    const [repetida] = await tx
      .select({ id: devolucoes.id })
      .from(devolucoes)
      .where(
        and(
          eq(devolucoes.empresaId, ctx.empresaId),
          eq(devolucoes.chaveIdempotencia, dados.chaveIdempotencia),
        ),
      );
    if (repetida) throw new DevolucaoJaGravada();
    if (venda.status !== 'FINALIZADA') {
      throw new ErroRegraNegocio(
        'VENDA_CANCELADA',
        `A venda ${venda.numero} foi cancelada: não há o que devolver.`,
      );
    }

    const itensVenda = await tx.select().from(vendasItens).where(eq(vendasItens.vendaId, venda.id));
    const porId = new Map(itensVenda.map((i) => [i.id, i]));
    const devolvidos = await this.devolvidosPorItem(tx, [venda.id]);
    const refs = await refsVariacoes(
      tx,
      ctx.empresaId,
      itensVenda.map((i) => i.variacaoId),
    );

    // Quantidade (D1) e valor (D2) de cada item.
    const linhas = dados.itens.map((pedido, k) => {
      const item = porId.get(pedido.vendaItemId);
      if (!item) {
        throw new ErroRegraNegocio('ITEM_INVALIDO', 'Um dos itens não é desta venda.', {
          caminho: ['itens', k, 'vendaItemId'],
        });
      }
      const ja = devolvidos.get(item.id) ?? { quantidade: 0, valor: 0 };
      const resta = item.quantidade - ja.quantidade;
      if (pedido.quantidade > resta) {
        const sku = refs.get(item.variacaoId)!.sku;
        throw new ErroRegraNegocio(
          'QUANTIDADE_DEVOLVIDA',
          resta === 0
            ? `${sku} já foi devolvido.`
            : `De ${sku} foram vendidas ${item.quantidade} e ${resta === 1 ? 'resta 1' : `restam ${resta}`} para devolver.`,
          { caminho: ['itens', k, 'quantidade'], resta },
        );
      }
      return { pedido, item, valor: valorDaDevolucao(item, ja, pedido.quantidade) };
    });
    const valorTotal = linhas.reduce((a, l) => a + l.valor, 0);

    // Restituição (D4): vale-troca qualquer um faz; dinheiro, só gerente ou com autorização.
    const reembolso = dados.restituicao === 'REEMBOLSO' && valorTotal > 0;
    let autorizador: string | null = null;
    if (reembolso) {
      await this.formas.ativas(tx, ctx, [dados.formaReembolsoId!]);
      if (!ctx.permissoes.has('vendas.reembolsar')) {
        if (!dados.autorizacaoId) {
          throw erroAutorizacaoNecessaria(
            ['REEMBOLSO'],
            'Só gerente ou administrador devolve dinheiro. Em vale-troca você pode fazer sozinho.',
          );
        }
        autorizador = await this.autorizacoes.travar(tx, ctx, dados.autorizacaoId, ['REEMBOLSO']);
      }
    }

    const [devolucaoId, ...itemIds] = (
      await tx.execute<{ id: string }>(
        sql`select uuidv7() as id from generate_series(1, ${linhas.length + 1})`,
      )
    ).rows.map((r) => r.id);
    const numero = await proximoNumero(tx, lojaId, 'DEVOLUCAO');
    const gravada = await tx
      .insert(devolucoes)
      .values({
        id: devolucaoId!,
        empresaId: ctx.empresaId,
        lojaId,
        numero,
        vendaId: venda.id,
        motivo: dados.motivo,
        valorTotal,
        valorVale: reembolso ? 0 : valorTotal,
        valorReembolso: reembolso ? valorTotal : 0,
        formaReembolsoId: reembolso ? dados.formaReembolsoId : null,
        reembolsoAutorizadoPor: autorizador,
        chaveIdempotencia: dados.chaveIdempotencia,
        criadoPor: ctx.usuarioId,
      })
      .onConflictDoNothing({ target: [devolucoes.empresaId, devolucoes.chaveIdempotencia] })
      .returning({ id: devolucoes.id });
    if (gravada.length === 0) throw new DevolucaoJaGravada();
    if (autorizador) await this.autorizacoes.registrarUso(tx, dados.autorizacaoId!, venda.id);

    await tx.insert(devolucoesItens).values(
      linhas.map((l, k) => ({
        id: itemIds[k]!,
        devolucaoId: devolucaoId!,
        vendaItemId: l.item.id,
        variacaoId: l.item.variacaoId,
        quantidade: l.pedido.quantidade,
        valor: l.valor,
        custoUnitario: l.item.custoUnitario,
        destino: l.pedido.destino,
      })),
    );
    // O que volta inteiro entra no estoque pelo custo com que saiu (D3); o com defeito não.
    await this.estoque.movimentar(tx, ctx, {
      lojaId,
      tipo: 'DEVOLUCAO',
      origemTipo: 'DEVOLUCAO',
      origemId: devolucaoId!,
      itens: linhas
        .map((l, k) => ({ l, k }))
        .filter(({ l }) => l.pedido.destino === 'ESTOQUE')
        .map(({ l, k }) => ({
          variacaoId: l.item.variacaoId,
          quantidade: l.pedido.quantidade,
          custoUnitario: custoDoBanco(l.item.custoUnitario),
          efeitoCusto: 'MEDIA' as const,
          origemItemId: itemIds[k]!,
        })),
    });
    return this.obter(ctx, devolucaoId!, tx);
  }

  private async porChave(ctx: Contexto, chave: string): Promise<DevolucaoDto | null> {
    const [d] = await this.banco
      .select({ id: devolucoes.id, lojaId: devolucoes.lojaId, criadoPor: devolucoes.criadoPor })
      .from(devolucoes)
      .where(and(eq(devolucoes.empresaId, ctx.empresaId), eq(devolucoes.chaveIdempotencia, chave)));
    if (!d) return null;
    if (d.lojaId !== ctx.lojaId || d.criadoPor !== ctx.usuarioId) {
      throw new ErroConflito(
        'Esta devolução já foi registrada por outro usuário ou em outra loja.',
        'CHAVE_REPETIDA',
      );
    }
    return this.obter(ctx, d.id);
  }

  /** Unidades e valor já devolvidos de cada item das vendas (devoluções que valem). */
  async devolvidosPorItem(
    executor: Executor,
    vendaIds: string[],
  ): Promise<Map<string, { quantidade: number; valor: number }>> {
    if (vendaIds.length === 0) return new Map();
    const linhas = await executor
      .select({
        vendaItemId: devolucoesItens.vendaItemId,
        quantidade: sql<number>`sum(${devolucoesItens.quantidade})::int`,
        valor: sql<number>`sum(${devolucoesItens.valor})::int`,
      })
      .from(devolucoesItens)
      .innerJoin(devolucoes, eq(devolucoes.id, devolucoesItens.devolucaoId))
      .where(and(inArray(devolucoes.vendaId, vendaIds), eq(devolucoes.status, 'CONFIRMADA')))
      .groupBy(devolucoesItens.vendaItemId);
    return new Map(linhas.map((l) => [l.vendaItemId, l]));
  }

  /* ── Cancelamento ────────────────────────────────────────────────────── */

  /**
   * Cancela a devolução (D6): os itens que tinham voltado ao estoque saem de novo e o vale
   * deixa de valer. Não dá se o vale já pagou uma venda (cancele a venda antes).
   */
  async cancelar(ctx: Contexto, id: string, dados: CancelarDocumento): Promise<DevolucaoDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      const [atual] = await tx
        .select({ status: devolucoes.status, numero: devolucoes.numero })
        .from(devolucoes)
        .where(and(eq(devolucoes.id, id), eq(devolucoes.lojaId, lojaId)))
        .for('update');
      if (!atual) throw new ErroNaoEncontrado('Devolução');
      if (atual.status === 'CANCELADA') {
        throw new ErroConflito(`A devolução ${atual.numero} já foi cancelada.`, 'JA_CANCELADA');
      }
      const [uso] = await tx
        .select({ numero: vendas.numero })
        .from(vendasVales)
        .innerJoin(vendas, eq(vendas.id, vendasVales.vendaId))
        .where(and(eq(vendasVales.devolucaoId, id), eq(vendas.status, 'FINALIZADA')))
        .orderBy(asc(vendas.numero))
        .limit(1);
      if (uso) {
        throw new ErroRegraNegocio(
          'VALE_USADO',
          `O vale da devolução ${atual.numero} já pagou a venda ${uso.numero}. Cancele a venda antes.`,
        );
      }
      const originais = await tx
        .select()
        .from(movimentacoes)
        .where(
          and(
            eq(movimentacoes.origemTipo, 'DEVOLUCAO'),
            eq(movimentacoes.origemId, id),
            eq(movimentacoes.tipo, 'DEVOLUCAO'),
          ),
        );
      await this.estoque.movimentar(tx, ctx, {
        lojaId,
        tipo: 'ESTORNO',
        origemTipo: 'DEVOLUCAO',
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
        .update(devolucoes)
        .set({
          status: 'CANCELADA',
          canceladoPor: ctx.usuarioId,
          canceladoEm: new Date(),
          motivoCancelamento: dados.motivo,
        })
        .where(eq(devolucoes.id, id));
      return this.obter(ctx, id, tx);
    });
  }

  /* ── Vale-troca ──────────────────────────────────────────────────────── */

  /** Vale procurado no caixa pelo número (é o número da devolução). */
  async vale(ctx: Contexto, numero: number): Promise<ValeTrocaDto> {
    const lojaId = exigirLoja(ctx);
    const [d] = await this.banco
      .select({
        id: devolucoes.id,
        numero: devolucoes.numero,
        status: devolucoes.status,
        valorVale: devolucoes.valorVale,
        usado: USADO_DO_VALE,
        criadoEm: devolucoes.criadoEm,
      })
      .from(devolucoes)
      .where(and(eq(devolucoes.lojaId, lojaId), eq(devolucoes.numero, numero)));
    if (!d) throw new ErroNaoEncontrado('Vale-troca');
    if (d.status === 'CANCELADA') {
      throw new ErroRegraNegocio('VALE_INVALIDO', `A devolução ${numero} foi cancelada.`);
    }
    if (d.valorVale === 0) {
      throw new ErroRegraNegocio(
        'VALE_INVALIDO',
        `A devolução ${numero} foi paga em dinheiro: não gerou vale-troca.`,
      );
    }
    return {
      devolucaoId: d.id,
      numero: d.numero,
      valor: d.valorVale,
      saldo: d.valorVale - d.usado,
      criadoEm: d.criadoEm.toISOString(),
    };
  }

  /**
   * Confere os vales usados numa venda (D5), travando cada um (ordem fixa) até o fim da
   * transação: dois caixas não gastam o mesmo saldo.
   */
  async reservarVales(
    tx: Executor,
    lojaId: string,
    vales: { devolucaoId: string; valor: number }[],
  ): Promise<void> {
    if (vales.length === 0) return;
    const ids = vales.map((v) => v.devolucaoId).sort();
    const linhas = await tx
      .select({
        id: devolucoes.id,
        numero: devolucoes.numero,
        status: devolucoes.status,
        valorVale: devolucoes.valorVale,
      })
      .from(devolucoes)
      .where(and(eq(devolucoes.lojaId, lojaId), inArray(devolucoes.id, ids)))
      .orderBy(asc(devolucoes.id))
      .for('update');
    const porId = new Map(linhas.map((l) => [l.id, l]));
    const usados = await tx
      .select({
        devolucaoId: vendasVales.devolucaoId,
        usado: sql<number>`sum(${vendasVales.valor})::int`,
      })
      .from(vendasVales)
      .innerJoin(vendas, eq(vendas.id, vendasVales.vendaId))
      .where(and(inArray(vendasVales.devolucaoId, ids), eq(vendas.status, 'FINALIZADA')))
      .groupBy(vendasVales.devolucaoId);
    const usadoPorId = new Map(usados.map((u) => [u.devolucaoId, u.usado]));
    for (const v of vales) {
      const d = porId.get(v.devolucaoId);
      if (!d || d.valorVale === 0) {
        throw new ErroRegraNegocio('VALE_INVALIDO', 'Vale-troca não encontrado nesta loja.');
      }
      if (d.status === 'CANCELADA') {
        throw new ErroRegraNegocio('VALE_INVALIDO', `O vale ${d.numero} foi cancelado.`);
      }
      const saldo = d.valorVale - (usadoPorId.get(d.id) ?? 0);
      if (v.valor > saldo) {
        throw new ErroRegraNegocio(
          'VALE_SEM_SALDO',
          saldo === 0
            ? `O vale ${d.numero} já foi todo usado.`
            : `O vale ${d.numero} tem ${formatarPreco(saldo)} de saldo.`,
          { numero: d.numero, saldo },
        );
      }
    }
  }

  /* ── Consultas ───────────────────────────────────────────────────────── */

  async listar(ctx: Contexto, filtro: FiltroDevolucoes): Promise<ListaDevolucoesDto> {
    const lojaId = exigirLoja(ctx);
    const { fusoHorario } = await this.empresa.configuracoes(this.banco, ctx.empresaId);
    const dia = sql`(${devolucoes.criadoEm} at time zone ${fusoHorario})::date`;
    const c: SQL[] = [eq(devolucoes.lojaId, lojaId)];
    if (filtro.numero) {
      c.push(eq(devolucoes.numero, filtro.numero));
    } else {
      if (filtro.de) c.push(sql`${dia} >= ${filtro.de}::date`);
      if (filtro.ate) c.push(sql`${dia} <= ${filtro.ate}::date`);
    }
    if (filtro.status) c.push(eq(devolucoes.status, filtro.status));
    if (filtro.comSaldo) {
      c.push(
        sql`${devolucoes.status} = 'CONFIRMADA' and ${devolucoes.valorVale} > ${USADO_DO_VALE}`,
      );
    }
    const onde = and(...c);
    const [linhas, total] = await Promise.all([
      this.consultaResumo(this.banco)
        .where(onde)
        .orderBy(desc(devolucoes.numero))
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco.$count(devolucoes, onde),
    ]);
    return {
      itens: linhas.map((l) => this.paraResumo(l)),
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  async obter(ctx: Contexto, id: string, executor: Executor = this.banco): Promise<DevolucaoDto> {
    const lojaId = exigirLoja(ctx);
    const [l] = await this.consultaResumo(executor).where(
      and(eq(devolucoes.id, id), eq(devolucoes.lojaId, lojaId)),
    );
    if (!l) throw new ErroNaoEncontrado('Devolução');
    // Em sequência: dentro de uma transação, a conexão é uma só.
    const itens = await executor
      .select()
      .from(devolucoesItens)
      .where(eq(devolucoesItens.devolucaoId, id))
      .orderBy(asc(devolucoesItens.id));
    const usos = await executor
      .select({
        vendaId: vendas.id,
        numero: vendas.numero,
        status: vendas.status,
        valor: vendasVales.valor,
        criadoEm: vendas.criadoEm,
      })
      .from(vendasVales)
      .innerJoin(vendas, eq(vendas.id, vendasVales.vendaId))
      .where(eq(vendasVales.devolucaoId, id))
      .orderBy(asc(vendas.numero));
    const refs = await refsVariacoes(
      executor,
      ctx.empresaId,
      itens.map((i) => i.variacaoId),
    );
    const pessoas = await nomesUsuarios(executor, [l.reembolsoAutorizadoPor, l.canceladoPor]);
    const pessoa = (u: string | null) => (u ? pessoas.get(u)! : null);
    const verCusto = podeVerCusto(ctx);
    const custoTotal = itens.reduce(
      (a, i) => a + centavosDoCusto(BigInt(i.quantidade) * custoDoBanco(i.custoUnitario)),
      0,
    );
    return {
      ...this.paraResumo(l),
      motivo: l.motivo,
      itens: itens.map((i) => ({
        id: i.id,
        vendaItemId: i.vendaItemId,
        variacao: refs.get(i.variacaoId)!,
        quantidade: i.quantidade,
        valor: i.valor,
        destino: i.destino,
        custoUnitario: verCusto ? custoParaNumero(custoDoBanco(i.custoUnitario)) : null,
      })),
      usosVale: usos.map((u) => ({
        venda: { id: u.vendaId, numero: u.numero, status: u.status },
        valor: u.valor,
        criadoEm: u.criadoEm.toISOString(),
      })),
      reembolsoAutorizadoPor: pessoa(l.reembolsoAutorizadoPor),
      custoTotal: verCusto ? custoTotal : null,
      cancelamento: l.canceladoPor
        ? {
            por: pessoa(l.canceladoPor)!,
            em: l.canceladoEm!.toISOString(),
            motivo: l.motivoCancelamento!,
          }
        : null,
    };
  }

  private consultaResumo(executor: Executor) {
    return executor
      .select({
        id: devolucoes.id,
        numero: devolucoes.numero,
        status: devolucoes.status,
        vendaId: vendas.id,
        vendaNumero: vendas.numero,
        motivo: devolucoes.motivo,
        valorTotal: devolucoes.valorTotal,
        valorVale: devolucoes.valorVale,
        valorReembolso: devolucoes.valorReembolso,
        usado: USADO_DO_VALE,
        formaId: formasPagamento.id,
        formaNome: formasPagamento.nome,
        formaTipo: formasPagamento.tipo,
        reembolsoAutorizadoPor: devolucoes.reembolsoAutorizadoPor,
        criadoPorId: usuarios.id,
        criadoPorNome: usuarios.nome,
        criadoEm: devolucoes.criadoEm,
        canceladoPor: devolucoes.canceladoPor,
        canceladoEm: devolucoes.canceladoEm,
        motivoCancelamento: devolucoes.motivoCancelamento,
        quantidadeUnidades: sql<number>`(select coalesce(sum(di.quantidade), 0)::int
          from devolucoes_itens di where di.devolucao_id = ${DEVOLUCAO_ID})`,
      })
      .from(devolucoes)
      .innerJoin(vendas, eq(vendas.id, devolucoes.vendaId))
      .innerJoin(usuarios, eq(usuarios.id, devolucoes.criadoPor))
      .leftJoin(formasPagamento, eq(formasPagamento.id, devolucoes.formaReembolsoId))
      .$dynamic();
  }

  private paraResumo(
    l: Awaited<ReturnType<ReturnType<DevolucoesService['consultaResumo']>['execute']>>[number],
  ): DevolucaoResumoDto {
    return {
      id: l.id,
      numero: l.numero,
      status: l.status,
      venda: { id: l.vendaId, numero: l.vendaNumero },
      quantidadeUnidades: l.quantidadeUnidades,
      valorTotal: l.valorTotal,
      valorVale: l.valorVale,
      saldoVale: l.status === 'CONFIRMADA' ? l.valorVale - l.usado : 0,
      valorReembolso: l.valorReembolso,
      formaReembolso: l.formaId ? { id: l.formaId, nome: l.formaNome!, tipo: l.formaTipo! } : null,
      criadoPor: { id: l.criadoPorId, nome: l.criadoPorNome },
      criadoEm: l.criadoEm.toISOString(),
    };
  }
}
