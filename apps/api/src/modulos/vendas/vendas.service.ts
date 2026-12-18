import { Inject, Injectable } from '@nestjs/common';
import {
  type AcaoAutorizacao,
  type CancelarVenda,
  calcularVenda,
  type CriarVenda,
  descontoAcimaDoLimite,
  type FiltroVendas,
  formatarPreco,
  type ListaVendasDto,
  type ParametrosVendaDto,
  percentualDesconto,
  MENSAGEM_VALE_SEM_TROCO,
  problemaNosPagamentos,
  type ResumoDevolucoesDto,
  type ResumoVendasDto,
  somaVales,
  trocoDosPagamentos,
  type VendaDto,
  type VendaResumoDto,
} from '@loja/shared';
import { and, asc, desc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import type { Contexto } from '../../comum/contexto.js';
import {
  ErroAplicacao,
  ErroConflito,
  ErroNaoEncontrado,
  ErroRegraNegocio,
} from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import {
  devolucoes,
  formasPagamento,
  movimentacoes,
  produtos,
  usuarios,
  variacoes,
  vendas,
  vendasItens,
  vendasPagamentos,
  vendasVales,
} from '../../db/schema/index.js';
import {
  exigirLoja,
  nomesUsuarios,
  podeVerCusto,
  proximoNumero,
  refsVariacoes,
} from '../estoque/comum.js';
import {
  centavosDoCusto,
  custoDoBanco,
  custoParaBanco,
  custoParaNumero,
} from '../estoque/custo.js';
import { EstoqueService } from '../estoque/estoque.service.js';
import { EmpresaService } from '../organizacao/empresa.service.js';
import { AutorizacoesService, erroAutorizacaoNecessaria } from './autorizacoes.service.js';
import { DevolucoesService } from './devolucoes.service.js';
import { FormasPagamentoService } from './formas-pagamento.service.js';

const VENDA_ID = sql.raw('"vendas"."id"');

/** Desfaz a transação quando outra requisição com a mesma chave gravou a venda antes. */
class VendaJaGravada extends Error {}

/**
 * Vendas (regras V1–V7). A venda nasce finalizada: cabeçalho, itens, pagamentos e baixas do
 * estoque são gravados numa única transação — ou tudo, ou nada (V1).
 */
@Injectable()
export class VendasService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly estoque: EstoqueService,
    private readonly empresa: EmpresaService,
    private readonly formas: FormasPagamentoService,
    private readonly autorizacoes: AutorizacoesService,
    private readonly devolucoes: DevolucoesService,
  ) {}

  async parametros(ctx: Contexto): Promise<ParametrosVendaDto> {
    const cfg = await this.empresa.configuracoes(this.banco, ctx.empresaId);
    return {
      formasPagamento: await this.formas.listar(ctx, { ativo: true }),
      descontoMaximoPct: ctx.permissoes.has('vendas.desconto_sem_limite')
        ? null
        : cfg.descontoMaximoVendedorPct,
      permiteAutorizarNegativo: cfg.permiteAutorizarEstoqueNegativo,
    };
  }

  /* ── Finalização ───────────────────────────────────────────────────────── */

  async criar(ctx: Contexto, dados: CriarVenda): Promise<VendaDto> {
    exigirLoja(ctx);
    // Mesma chave já gravada (clique duplo, nova tentativa depois de a conexão cair): V2.
    const anterior = await this.porChave(ctx, dados.chaveIdempotencia);
    if (anterior) return anterior;
    try {
      return await this.banco.transaction((tx) => this.gravar(tx, ctx, dados));
    } catch (e) {
      if (e instanceof VendaJaGravada) return (await this.porChave(ctx, dados.chaveIdempotencia))!;
      // A requisição repetida pode esbarrar numa regra antes de chegar à chave: esperou a trava do
      // vale ou da autorização, e a outra, ao gravar, usou o saldo do vale ou a autorização.
      // Se a venda desta chave já existe, a resposta é ela, não o erro (V2).
      if (e instanceof ErroAplicacao) {
        const gravada = await this.porChave(ctx, dados.chaveIdempotencia);
        if (gravada) return gravada;
      }
      throw e;
    }
  }

  private async gravar(tx: Executor, ctx: Contexto, dados: CriarVenda): Promise<VendaDto> {
    const lojaId = exigirLoja(ctx);
    const ids = dados.itens.map((i) => i.variacaoId);

    // Preço de agora (regra V3). Se mudou desde que a tela mostrou, não cobra outro valor.
    const precos = await tx
      .select({
        id: variacoes.id,
        sku: variacoes.sku,
        preco: sql<number>`coalesce(${variacoes.precoVenda}, ${produtos.precoVenda})`,
      })
      .from(variacoes)
      .innerJoin(produtos, eq(produtos.id, variacoes.produtoId))
      .where(and(eq(variacoes.empresaId, ctx.empresaId), inArray(variacoes.id, ids)));
    const precoPorId = new Map(precos.map((p) => [p.id, p]));
    const faltando = ids.filter((id) => !precoPorId.has(id));
    if (faltando.length > 0) {
      throw new ErroRegraNegocio('VARIACAO_INVALIDA', 'Um dos itens não existe no catálogo.', {
        variacaoIds: faltando,
      });
    }
    const alterados = dados.itens
      .map((i) => ({ i, atual: precoPorId.get(i.variacaoId)! }))
      .filter(({ i, atual }) => atual.preco !== i.precoUnitario)
      .map(({ i, atual }) => ({
        variacaoId: i.variacaoId,
        sku: atual.sku,
        precoAnterior: i.precoUnitario,
        precoAtual: atual.preco,
      }));
    if (alterados.length > 0) {
      const [a] = alterados;
      throw new ErroAplicacao(
        409,
        'PRECO_ALTERADO',
        alterados.length === 1
          ? `O preço de ${a!.sku} mudou de ${formatarPreco(a!.precoAnterior)} para ${formatarPreco(a!.precoAtual)}. Confira a venda.`
          : `O preço de ${alterados.length} itens mudou. Confira a venda.`,
        { itens: alterados },
      );
    }

    const calculo = calcularVenda(dados.itens, dados.descontoGeral);
    // Vale-troca paga parte do total, sem troco (regra D5); o resto vai nos pagamentos.
    const totalVales = somaVales(dados.vales);
    if (totalVales > calculo.total) {
      throw new ErroRegraNegocio('VALE_SEM_TROCO', MENSAGEM_VALE_SEM_TROCO);
    }
    await this.devolucoes.reservarVales(tx, lojaId, dados.vales);

    // Pagamentos (regra V5).
    const formas = await this.formas.ativas(
      tx,
      ctx,
      dados.pagamentos.map((p) => p.formaPagamentoId),
    );
    const pagamentos = dados.pagamentos.map((p) => ({
      ...p,
      tipo: formas.get(p.formaPagamentoId)!.tipo,
    }));
    const problema = problemaNosPagamentos(calculo.total - totalVales, pagamentos);
    if (problema) throw new ErroRegraNegocio('PAGAMENTO_INVALIDO', problema);

    // O que o usuário não pode fazer sozinho precisa de autorização do gerente.
    const cfg = await this.empresa.configuracoes(tx, ctx.empresaId);
    const precisa: AcaoAutorizacao[] = [];
    const descontoAlto =
      calculo.descontoTotal > 0 && descontoAcimaDoLimite(calculo, cfg.descontoMaximoVendedorPct);
    if (descontoAlto && !ctx.permissoes.has('vendas.desconto_sem_limite')) {
      precisa.push('DESCONTO');
    }
    if (dados.autorizarNegativo && !ctx.permissoes.has('estoque.autorizar_negativo')) {
      precisa.push('ESTOQUE_NEGATIVO');
    }
    let autorizador: string | null = null;
    if (precisa.length > 0) {
      if (!dados.autorizacaoId) {
        throw erroAutorizacaoNecessaria(
          precisa,
          precisa.includes('DESCONTO')
            ? `O desconto de ${percentualDesconto(calculo).toLocaleString('pt-BR')}% passa do seu limite de ${cfg.descontoMaximoVendedorPct.toLocaleString('pt-BR')}%.`
            : 'Só um gerente pode liberar saldo negativo.',
        );
      }
      autorizador = await this.autorizacoes.travar(tx, ctx, dados.autorizacaoId, precisa);
    }

    // Ids gerados antes: a movimentação aponta para o item, e o item guarda o custo dela.
    const [vendaId, ...itemIds] = (
      await tx.execute<{ id: string }>(
        sql`select uuidv7() as id from generate_series(1, ${dados.itens.length + 1})`,
      )
    ).rows.map((r) => r.id);
    const numero = await proximoNumero(tx, lojaId, 'VENDA');
    const gravada = await tx
      .insert(vendas)
      .values({
        id: vendaId!,
        empresaId: ctx.empresaId,
        lojaId,
        numero,
        vendedorId: ctx.usuarioId,
        subtotal: calculo.subtotal,
        descontoItens: calculo.descontoItens,
        descontoGeral: calculo.descontoGeral,
        total: calculo.total,
        troco: trocoDosPagamentos(pagamentos),
        chaveIdempotencia: dados.chaveIdempotencia,
        observacao: dados.observacao,
        descontoAutorizadoPor: descontoAlto
          ? precisa.includes('DESCONTO')
            ? autorizador
            : ctx.usuarioId
          : null,
      })
      .onConflictDoNothing({ target: [vendas.empresaId, vendas.chaveIdempotencia] })
      .returning({ id: vendas.id });
    // A outra requisição com a mesma chave terminou primeiro: esta é desfeita.
    if (gravada.length === 0) throw new VendaJaGravada();
    if (autorizador) await this.autorizacoes.registrarUso(tx, dados.autorizacaoId!, vendaId!);
    if (dados.vales.length > 0) {
      await tx.insert(vendasVales).values(
        dados.vales.map((v) => ({
          vendaId: vendaId!,
          devolucaoId: v.devolucaoId,
          valor: v.valor,
        })),
      );
    }

    const baixas = await this.estoque.movimentar(tx, ctx, {
      lojaId,
      tipo: 'VENDA',
      origemTipo: 'VENDA',
      origemId: vendaId!,
      autorizarNegativo: dados.autorizarNegativo,
      autorizadoPor: precisa.includes('ESTOQUE_NEGATIVO') ? autorizador! : undefined,
      itens: dados.itens.map((i, k) => ({
        variacaoId: i.variacaoId,
        quantidade: -i.quantidade,
        efeitoCusto: 'NENHUM',
        origemItemId: itemIds[k]!,
      })),
    });
    const custoPorVariacao = new Map(baixas.map((b) => [b.variacaoId, b.custoUnitario]));
    await tx.insert(vendasItens).values(
      calculo.itens.map((c, k) => ({
        id: itemIds[k]!,
        vendaId: vendaId!,
        variacaoId: dados.itens[k]!.variacaoId,
        quantidade: c.quantidade,
        precoUnitario: c.precoUnitario,
        descontoItem: c.descontoItem,
        descontoRateado: c.descontoRateado,
        total: c.total,
        custoUnitario: custoParaBanco(custoPorVariacao.get(dados.itens[k]!.variacaoId)!),
      })),
    );
    if (pagamentos.length > 0) {
      await tx.insert(vendasPagamentos).values(
        pagamentos.map((p) => ({
          vendaId: vendaId!,
          formaPagamentoId: p.formaPagamentoId,
          valor: p.valor,
          parcelas: p.parcelas,
          valorRecebido: p.valorRecebido,
        })),
      );
    }
    return this.obter(ctx, vendaId!, tx);
  }

  private async porChave(ctx: Contexto, chave: string): Promise<VendaDto | null> {
    const [v] = await this.banco
      .select({ id: vendas.id, lojaId: vendas.lojaId, vendedorId: vendas.vendedorId })
      .from(vendas)
      .where(and(eq(vendas.empresaId, ctx.empresaId), eq(vendas.chaveIdempotencia, chave)));
    if (!v) return null;
    if (v.lojaId !== ctx.lojaId || v.vendedorId !== ctx.usuarioId) {
      throw new ErroConflito(
        'Esta venda já foi registrada por outro usuário ou em outra loja.',
        'CHAVE_REPETIDA',
      );
    }
    return this.obter(ctx, v.id);
  }

  /* ── Cancelamento ──────────────────────────────────────────────────────── */

  /** Cancela a venda (V6): os itens voltam ao estoque pelo custo com que saíram. */
  async cancelar(ctx: Contexto, id: string, dados: CancelarVenda): Promise<VendaDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      const [atual] = await tx
        .select({ status: vendas.status, numero: vendas.numero })
        .from(vendas)
        .where(and(eq(vendas.id, id), eq(vendas.lojaId, lojaId)))
        .for('update');
      if (!atual) throw new ErroNaoEncontrado('Venda');
      if (atual.status === 'CANCELADA') {
        throw new ErroConflito(`A venda ${atual.numero} já foi cancelada.`, 'JA_CANCELADA');
      }
      // Com devolução, os itens devolvidos já voltaram: cancelar devolveria de novo (D8).
      const [devolucao] = await tx
        .select({ numero: devolucoes.numero })
        .from(devolucoes)
        .where(and(eq(devolucoes.vendaId, id), eq(devolucoes.status, 'CONFIRMADA')))
        .orderBy(asc(devolucoes.numero))
        .limit(1);
      if (devolucao) {
        throw new ErroRegraNegocio(
          'VENDA_COM_DEVOLUCAO',
          `A venda ${atual.numero} tem a devolução ${devolucao.numero}. Para desfazer o resto, devolva os itens que faltam; para cancelar a venda, cancele a devolução antes.`,
        );
      }
      let autorizador: string | null = null;
      if (!ctx.permissoes.has('vendas.cancelar')) {
        if (!dados.autorizacaoId) {
          throw erroAutorizacaoNecessaria(
            ['CANCELAR_VENDA'],
            'Só gerente ou administrador cancela venda.',
          );
        }
        autorizador = await this.autorizacoes.travar(tx, ctx, dados.autorizacaoId, [
          'CANCELAR_VENDA',
        ]);
        await this.autorizacoes.registrarUso(tx, dados.autorizacaoId, id);
      }
      const originais = await tx
        .select()
        .from(movimentacoes)
        .where(
          and(
            eq(movimentacoes.origemTipo, 'VENDA'),
            eq(movimentacoes.origemId, id),
            eq(movimentacoes.tipo, 'VENDA'),
          ),
        );
      await this.estoque.movimentar(tx, ctx, {
        lojaId,
        tipo: 'ESTORNO',
        origemTipo: 'VENDA',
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
        .update(vendas)
        .set({
          status: 'CANCELADA',
          canceladoPor: ctx.usuarioId,
          canceladoEm: new Date(),
          motivoCancelamento: dados.motivo,
          cancelamentoAutorizadoPor: autorizador,
        })
        .where(eq(vendas.id, id));
      return this.obter(ctx, id, tx);
    });
  }

  /* ── Consultas ─────────────────────────────────────────────────────────── */

  async listar(ctx: Contexto, filtro: FiltroVendas): Promise<ListaVendasDto> {
    const lojaId = exigirLoja(ctx);
    const { fusoHorario } = await this.empresa.configuracoes(this.banco, ctx.empresaId);
    const dia = sql`(${vendas.criadoEm} at time zone ${fusoHorario})::date`;
    const c: SQL[] = [eq(vendas.lojaId, lojaId)];
    if (filtro.de) c.push(sql`${dia} >= ${filtro.de}::date`);
    if (filtro.ate) c.push(sql`${dia} <= ${filtro.ate}::date`);
    if (filtro.vendedorId) c.push(eq(vendas.vendedorId, filtro.vendedorId));
    if (filtro.numero) c.push(eq(vendas.numero, filtro.numero));
    if (filtro.formaPagamentoId) {
      c.push(sql`exists (select 1 from vendas_pagamentos p
        where p.venda_id = ${VENDA_ID} and p.forma_pagamento_id = ${filtro.formaPagamentoId})`);
    }
    if (filtro.variacaoId) {
      c.push(sql`exists (select 1 from vendas_itens i
        where i.venda_id = ${VENDA_ID} and i.variacao_id = ${filtro.variacaoId})`);
    }
    const semStatus = and(...c);
    const onde = filtro.status ? and(semStatus, eq(vendas.status, filtro.status)) : semStatus;
    // O resumo (fechamento) só soma vendas finalizadas.
    const finalizadas = and(semStatus, eq(vendas.status, 'FINALIZADA'));
    const contaResumo = filtro.status === 'CANCELADA' ? sql`false` : finalizadas;

    const [linhas, total, [totais], porForma, [vales], devolucoesDoPeriodo] = await Promise.all([
      this.consultaResumo(this.banco)
        .where(onde)
        .orderBy(desc(vendas.numero))
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco.$count(vendas, onde),
      this.banco
        .select({
          quantidade: sql<number>`count(*)::int`,
          total: sql<number>`coalesce(sum(${vendas.total}), 0)::int`,
          desconto: sql<number>`coalesce(sum(${vendas.descontoItens} + ${vendas.descontoGeral}), 0)::int`,
          troco: sql<number>`coalesce(sum(${vendas.troco}), 0)::int`,
        })
        .from(vendas)
        .where(contaResumo),
      this.banco
        .select({
          id: formasPagamento.id,
          nome: formasPagamento.nome,
          tipo: formasPagamento.tipo,
          total: sql<number>`sum(${vendasPagamentos.valor})::int`,
        })
        .from(vendasPagamentos)
        .innerJoin(vendas, eq(vendas.id, vendasPagamentos.vendaId))
        .innerJoin(formasPagamento, eq(formasPagamento.id, vendasPagamentos.formaPagamentoId))
        .where(contaResumo)
        .groupBy(formasPagamento.id)
        .orderBy(asc(formasPagamento.criadoEm)),
      this.banco
        .select({ total: sql<number>`coalesce(sum(${vendasVales.valor}), 0)::int` })
        .from(vendasVales)
        .innerJoin(vendas, eq(vendas.id, vendasVales.vendaId))
        .where(contaResumo),
      // Devoluções do período (gaveta: o dinheiro devolvido sai dela); na busca por número, não.
      filtro.numero ? Promise.resolve(null) : this.devolucoesDoPeriodo(lojaId, filtro, fusoHorario),
    ]);
    const resumo: ResumoVendasDto = {
      quantidade: totais!.quantidade,
      total: totais!.total,
      descontoTotal: totais!.desconto,
      troco: totais!.troco,
      porForma: porForma.map((f) => ({
        formaPagamento: { id: f.id, nome: f.nome, tipo: f.tipo },
        total: f.total,
      })),
      valesUsados: vales!.total,
      devolucoes: devolucoesDoPeriodo,
    };
    return {
      itens: linhas.map((l) => this.paraResumo(l)),
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
      resumo,
    };
  }

  private async devolucoesDoPeriodo(
    lojaId: string,
    filtro: FiltroVendas,
    fuso: string,
  ): Promise<ResumoDevolucoesDto> {
    const dia = sql`(${devolucoes.criadoEm} at time zone ${fuso})::date`;
    const c: SQL[] = [eq(devolucoes.lojaId, lojaId), eq(devolucoes.status, 'CONFIRMADA')];
    if (filtro.de) c.push(sql`${dia} >= ${filtro.de}::date`);
    if (filtro.ate) c.push(sql`${dia} <= ${filtro.ate}::date`);
    const onde = and(...c);
    const [[t], porForma] = await Promise.all([
      this.banco
        .select({
          quantidade: sql<number>`count(*)::int`,
          valor: sql<number>`coalesce(sum(${devolucoes.valorTotal}), 0)::int`,
          valorVale: sql<number>`coalesce(sum(${devolucoes.valorVale}), 0)::int`,
          valorReembolso: sql<number>`coalesce(sum(${devolucoes.valorReembolso}), 0)::int`,
        })
        .from(devolucoes)
        .where(onde),
      this.banco
        .select({
          id: formasPagamento.id,
          nome: formasPagamento.nome,
          tipo: formasPagamento.tipo,
          total: sql<number>`sum(${devolucoes.valorReembolso})::int`,
        })
        .from(devolucoes)
        .innerJoin(formasPagamento, eq(formasPagamento.id, devolucoes.formaReembolsoId))
        .where(onde)
        .groupBy(formasPagamento.id)
        .orderBy(asc(formasPagamento.criadoEm)),
    ]);
    return {
      ...t!,
      reembolsosPorForma: porForma.map((f) => ({
        formaPagamento: { id: f.id, nome: f.nome, tipo: f.tipo },
        total: f.total,
      })),
    };
  }

  async obter(ctx: Contexto, id: string, executor: Executor = this.banco): Promise<VendaDto> {
    const lojaId = exigirLoja(ctx);
    const [l] = await this.consultaResumo(executor).where(
      and(eq(vendas.id, id), eq(vendas.lojaId, lojaId)),
    );
    if (!l) throw new ErroNaoEncontrado('Venda');
    // Em sequência: dentro de uma transação, a conexão é uma só.
    const itens = await executor
      .select()
      .from(vendasItens)
      .where(eq(vendasItens.vendaId, id))
      .orderBy(asc(vendasItens.id));
    const pagamentos = await executor
      .select({
        id: vendasPagamentos.id,
        formaId: formasPagamento.id,
        formaNome: formasPagamento.nome,
        formaTipo: formasPagamento.tipo,
        valor: vendasPagamentos.valor,
        parcelas: vendasPagamentos.parcelas,
        valorRecebido: vendasPagamentos.valorRecebido,
      })
      .from(vendasPagamentos)
      .innerJoin(formasPagamento, eq(formasPagamento.id, vendasPagamentos.formaPagamentoId))
      .where(eq(vendasPagamentos.vendaId, id))
      .orderBy(asc(vendasPagamentos.id));
    const [negativo] = await executor
      .select({ autorizadoPor: movimentacoes.autorizadoPor })
      .from(movimentacoes)
      .where(
        and(
          eq(movimentacoes.origemTipo, 'VENDA'),
          eq(movimentacoes.origemId, id),
          eq(movimentacoes.tipo, 'VENDA'),
          sql`${movimentacoes.autorizadoPor} is not null`,
        ),
      )
      .limit(1);
    const devolvidos = await this.devolucoes.devolvidosPorItem(executor, [id]);
    const vales = await executor
      .select({
        devolucaoId: vendasVales.devolucaoId,
        numero: devolucoes.numero,
        valor: vendasVales.valor,
      })
      .from(vendasVales)
      .innerJoin(devolucoes, eq(devolucoes.id, vendasVales.devolucaoId))
      .where(eq(vendasVales.vendaId, id))
      .orderBy(asc(devolucoes.numero));
    const devolucoesDaVenda = await executor
      .select({
        id: devolucoes.id,
        numero: devolucoes.numero,
        status: devolucoes.status,
        valorTotal: devolucoes.valorTotal,
        criadoEm: devolucoes.criadoEm,
      })
      .from(devolucoes)
      .where(eq(devolucoes.vendaId, id))
      .orderBy(asc(devolucoes.numero));
    const refs = await refsVariacoes(
      executor,
      ctx.empresaId,
      itens.map((i) => i.variacaoId),
    );
    const pessoas = await nomesUsuarios(executor, [
      l.descontoAutorizadoPor,
      l.canceladoPor,
      l.cancelamentoAutorizadoPor,
      negativo?.autorizadoPor ?? null,
    ]);
    const pessoa = (id: string | null | undefined) => (id ? pessoas.get(id)! : null);
    const verCusto = podeVerCusto(ctx);
    // Cada item arredondado para o centavo, como nos relatórios (somam o mesmo).
    const custoTotal = itens.reduce(
      (a, i) => a + centavosDoCusto(BigInt(i.quantidade) * custoDoBanco(i.custoUnitario)),
      0,
    );
    return {
      ...this.paraResumo(l),
      descontoItens: l.descontoItens,
      descontoGeral: l.descontoGeral,
      troco: l.troco,
      observacao: l.observacao,
      itens: itens.map((i) => ({
        id: i.id,
        variacao: refs.get(i.variacaoId)!,
        quantidade: i.quantidade,
        precoUnitario: i.precoUnitario,
        descontoItem: i.descontoItem,
        descontoRateado: i.descontoRateado,
        total: i.total,
        custoUnitario: verCusto ? custoParaNumero(custoDoBanco(i.custoUnitario)) : null,
        quantidadeDevolvida: devolvidos.get(i.id)?.quantidade ?? 0,
        valorDevolvido: devolvidos.get(i.id)?.valor ?? 0,
      })),
      pagamentos: pagamentos.map((p) => ({
        id: p.id,
        formaPagamento: { id: p.formaId, nome: p.formaNome, tipo: p.formaTipo },
        valor: p.valor,
        parcelas: p.parcelas,
        valorRecebido: p.valorRecebido,
        troco: p.valorRecebido === null ? 0 : p.valorRecebido - p.valor,
      })),
      descontoAutorizadoPor: pessoa(l.descontoAutorizadoPor),
      negativoAutorizadoPor: pessoa(negativo?.autorizadoPor),
      custoTotal: verCusto ? custoTotal : null,
      cancelamento: l.canceladoPor
        ? {
            por: pessoa(l.canceladoPor)!,
            em: l.canceladoEm!.toISOString(),
            motivo: l.motivoCancelamento!,
            autorizadoPor: pessoa(l.cancelamentoAutorizadoPor),
          }
        : null,
      vales,
      devolucoes: devolucoesDaVenda.map((d) => ({ ...d, criadoEm: d.criadoEm.toISOString() })),
    };
  }

  private consultaResumo(executor: Executor) {
    return executor
      .select({
        id: vendas.id,
        numero: vendas.numero,
        status: vendas.status,
        vendedorId: usuarios.id,
        vendedorNome: usuarios.nome,
        subtotal: vendas.subtotal,
        descontoItens: vendas.descontoItens,
        descontoGeral: vendas.descontoGeral,
        total: vendas.total,
        troco: vendas.troco,
        observacao: vendas.observacao,
        criadoEm: vendas.criadoEm,
        descontoAutorizadoPor: vendas.descontoAutorizadoPor,
        canceladoPor: vendas.canceladoPor,
        canceladoEm: vendas.canceladoEm,
        motivoCancelamento: vendas.motivoCancelamento,
        cancelamentoAutorizadoPor: vendas.cancelamentoAutorizadoPor,
        quantidadeItens: sql<number>`(select count(*)::int from vendas_itens i where i.venda_id = ${VENDA_ID})`,
        quantidadeUnidades: sql<number>`(select coalesce(sum(i.quantidade), 0)::int from vendas_itens i where i.venda_id = ${VENDA_ID})`,
        formasPagamento: sql<string | null>`(select string_agg(x.nome, ' + ' order by x.nome)
          from (select distinct f.nome
                  from vendas_pagamentos p join formas_pagamento f on f.id = p.forma_pagamento_id
                 where p.venda_id = ${VENDA_ID}
                union
                select 'Vale-troca' from vendas_vales vv where vv.venda_id = ${VENDA_ID}) x)`,
      })
      .from(vendas)
      .innerJoin(usuarios, eq(usuarios.id, vendas.vendedorId))
      .$dynamic();
  }

  private paraResumo(
    l: Awaited<ReturnType<ReturnType<VendasService['consultaResumo']>['execute']>>[number],
  ): VendaResumoDto {
    return {
      id: l.id,
      numero: l.numero,
      status: l.status,
      vendedor: { id: l.vendedorId, nome: l.vendedorNome },
      quantidadeItens: l.quantidadeItens,
      quantidadeUnidades: l.quantidadeUnidades,
      subtotal: l.subtotal,
      descontoTotal: l.descontoItens + l.descontoGeral,
      total: l.total,
      formasPagamento: l.formasPagamento ?? '—',
      criadoEm: l.criadoEm.toISOString(),
    };
  }
}
