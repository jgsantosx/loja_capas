import { Inject, Injectable } from '@nestjs/common';
import {
  type AtualizarEstoque,
  type ConferenciaDto,
  type FiltroMovimentacoes,
  type MovimentacaoDto,
  type OrigemMovimentacao,
  type Pagina,
  ROTULOS_MOTIVO_SAIDA,
  type SaldoLojaDto,
  type TipoMovimentacao,
  type VariacaoRefDto,
} from '@loja/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Contexto } from '../../comum/contexto.js';
import { ErroRegraNegocio, ErroSemPermissao } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import {
  devolucoes,
  entradas,
  estoques,
  fornecedores,
  inventarios,
  lojas,
  movimentacoes,
  saidas,
  usuarios,
  variacoes,
  vendas,
} from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { EmpresaService } from '../organizacao/empresa.service.js';
import { exigirLoja, podeVerCusto, refsVariacoes, validarVariacoes } from './comum.js';
import {
  type Custo,
  custoDoBanco,
  custoParaBanco,
  custoParaNumero,
  mediaAposEntrada,
  mediaAposRemoverEntrada,
} from './custo.js';

export interface ItemMovimento {
  variacaoId: string;
  /** Quanto entra (+) ou sai (−). */
  quantidade?: number;
  /** No lugar de `quantidade`: leva o saldo a este valor (ajuste de inventário). */
  saldoFinal?: number;
  /** Custo de uma unidade. Sem ele, o item entra ou sai pelo custo médio atual. */
  custoUnitario?: Custo | null;
  /**
   * MEDIA: o custo informado entra na média (entradas — regra C1).
   * REMOVER: o custo informado sai da média (estorno de entrada).
   * NENHUM: não mexe na média (saídas e ajustes — regra C2).
   */
  efeitoCusto: 'MEDIA' | 'REMOVER' | 'NENHUM';
  origemItemId?: string | null;
  estornaId?: string | null;
}

export interface Movimento {
  lojaId: string;
  tipo: TipoMovimentacao;
  origemTipo: OrigemMovimentacao;
  origemId: string;
  /** Libera saldo negativo, registrando quem autorizou (regra E4). */
  autorizarNegativo?: boolean;
  /**
   * Gerente que liberou o saldo negativo no caixa de outro usuário (autorização já conferida
   * por quem chama). Sem ele, quem autoriza é o próprio usuário, que precisa da permissão.
   */
  autorizadoPor?: string;
  itens: ItemMovimento[];
}

export interface ItemMovimentado {
  variacaoId: string;
  /** `null` quando não houve mudança (ajuste para o mesmo saldo). */
  movimentacaoId: string | null;
  quantidade: number;
  saldoAnterior: number;
  saldoApos: number;
  custoUnitario: Custo;
}

interface EstadoSaldo {
  sku: string;
  inicial: number;
  quantidade: number;
  custoInicial: Custo;
  custo: Custo;
  ultimoCusto: Custo | null;
}

/** Linhas por comando nas gravações em lote. */
const BLOCO = 1000;

const autorizador = alias(usuarios, 'autorizador');
const estorno = alias(movimentacoes, 'estorno');

@Injectable()
export class EstoqueService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly empresa: EmpresaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /**
   * ÚNICO ponto que altera saldos (regra E1). Roda dentro da transação de quem chama (entrada,
   * saída, inventário, venda): trava os saldos em ordem fixa de SKU (evita impasse entre
   * transações — regra E5), calcula o novo saldo e custo médio, grava uma movimentação por
   * item e atualiza o saldo só se ele ainda for o lido (atualização condicional).
   */
  async movimentar(tx: Executor, ctx: Contexto, mov: Movimento): Promise<ItemMovimentado[]> {
    if (
      mov.autorizarNegativo &&
      !mov.autorizadoPor &&
      !ctx.permissoes.has('estoque.autorizar_negativo')
    ) {
      throw new ErroSemPermissao('Você não pode autorizar estoque negativo.');
    }
    const ids = mov.itens.map((i) => i.variacaoId);
    if (new Set(ids).size !== ids.length) {
      throw new Error('movimentar: o mesmo SKU aparece duas vezes no movimento');
    }
    if (ids.length === 0) return [];
    const ordenados = [...ids].sort();

    // Garante a linha de saldo de cada SKU na loja e trava todas, sempre na mesma ordem.
    await tx
      .insert(estoques)
      .values(
        ordenados.map((variacaoId) => ({
          empresaId: ctx.empresaId,
          lojaId: mov.lojaId,
          variacaoId,
        })),
      )
      .onConflictDoNothing();
    const travados = await tx
      .select({
        variacaoId: estoques.variacaoId,
        quantidade: estoques.quantidade,
        custoMedio: estoques.custoMedio,
        sku: variacoes.sku,
      })
      .from(estoques)
      .innerJoin(variacoes, eq(variacoes.id, estoques.variacaoId))
      .where(and(eq(estoques.lojaId, mov.lojaId), inArray(estoques.variacaoId, ordenados)))
      .orderBy(asc(estoques.variacaoId))
      .for('update', { of: estoques });

    const estado = new Map<string, EstadoSaldo>(
      travados.map((t) => {
        const custo = custoDoBanco(t.custoMedio);
        return [
          t.variacaoId,
          {
            sku: t.sku,
            inicial: t.quantidade,
            quantidade: t.quantidade,
            custoInicial: custo,
            custo,
            ultimoCusto: null,
          },
        ];
      }),
    );

    const resultados: ItemMovimentado[] = [];
    const insuficientes: { sku: string; saldo: number; quantidade: number }[] = [];
    const linhas: (typeof movimentacoes.$inferInsert)[] = [];

    for (const item of mov.itens) {
      const e = estado.get(item.variacaoId)!;
      const antes = e.quantidade;
      const q = item.saldoFinal !== undefined ? item.saldoFinal - antes : item.quantidade!;
      if (q === 0) {
        resultados.push({
          variacaoId: item.variacaoId,
          movimentacaoId: null,
          quantidade: 0,
          saldoAnterior: antes,
          saldoApos: antes,
          custoUnitario: e.custo,
        });
        continue;
      }
      const depois = antes + q;
      const informado = item.custoUnitario ?? null;
      let custoUnitario = e.custo;
      let novoMedio = e.custo;
      if (q > 0 && item.efeitoCusto === 'MEDIA' && informado !== null) {
        custoUnitario = informado;
        novoMedio = mediaAposEntrada(antes, e.custo, q, informado);
        e.ultimoCusto = informado;
      } else if (q < 0 && item.efeitoCusto === 'REMOVER' && informado !== null) {
        custoUnitario = informado;
        novoMedio = mediaAposRemoverEntrada(antes, e.custo, -q, informado);
      }
      const ficaNegativo = q < 0 && depois < 0;
      if (ficaNegativo) insuficientes.push({ sku: e.sku, saldo: antes, quantidade: -q });
      e.quantidade = depois;
      e.custo = novoMedio;
      linhas.push({
        empresaId: ctx.empresaId,
        lojaId: mov.lojaId,
        variacaoId: item.variacaoId,
        tipo: mov.tipo,
        quantidade: q,
        custoUnitario: custoParaBanco(custoUnitario),
        saldoApos: depois,
        custoMedioApos: custoParaBanco(novoMedio),
        origemTipo: mov.origemTipo,
        origemId: mov.origemId,
        origemItemId: item.origemItemId ?? null,
        estornaId: item.estornaId ?? null,
        autorizadoPor: ficaNegativo ? (mov.autorizadoPor ?? ctx.usuarioId) : null,
        usuarioId: ctx.usuarioId,
      });
      resultados.push({
        variacaoId: item.variacaoId,
        movimentacaoId: null,
        quantidade: q,
        saldoAnterior: antes,
        saldoApos: depois,
        custoUnitario,
      });
    }

    if (insuficientes.length > 0) {
      // A empresa pode desligar a liberação de saldo negativo (configuração da regra E4).
      const { permiteAutorizarEstoqueNegativo: autorizavel } = await this.empresa.configuracoes(
        tx,
        ctx.empresaId,
      );
      if (!mov.autorizarNegativo || !autorizavel) {
        const [primeiro] = insuficientes;
        const dica = autorizavel
          ? ' Um gerente pode autorizar saldo negativo.'
          : ' A empresa não permite saldo negativo.';
        throw new ErroRegraNegocio(
          'ESTOQUE_INSUFICIENTE',
          (insuficientes.length === 1
            ? `Estoque insuficiente de ${primeiro!.sku}: há ${primeiro!.saldo} e a saída é de ${primeiro!.quantidade}.`
            : `Estoque insuficiente em ${insuficientes.length} itens.`) + dica,
          { itens: insuficientes, autorizavel },
        );
      }
    }
    if (linhas.length === 0) return resultados;

    // Em blocos: o Postgres aceita até 65.535 parâmetros por comando (carga inicial grande).
    const idPorVariacao = new Map<string, string>();
    for (let i = 0; i < linhas.length; i += BLOCO) {
      const gravadas = await tx
        .insert(movimentacoes)
        .values(linhas.slice(i, i + BLOCO))
        .returning({ id: movimentacoes.id, variacaoId: movimentacoes.variacaoId });
      for (const g of gravadas) idPorVariacao.set(g.variacaoId, g.id);
    }
    for (const r of resultados) r.movimentacaoId = idPorVariacao.get(r.variacaoId) ?? null;

    const alterados = [...estado.entries()].filter(
      ([, e]) => e.quantidade !== e.inicial || e.custo !== e.custoInicial || e.ultimoCusto !== null,
    );
    const valores = sql.join(
      alterados.map(
        ([id, e]) =>
          sql`(${id}::uuid, ${e.inicial}::int, ${e.quantidade}::int, ${custoParaBanco(e.custo)}::numeric, ${
            e.ultimoCusto === null ? null : custoParaBanco(e.ultimoCusto)
          }::numeric)`,
      ),
      sql`, `,
    );
    const atualizados = await tx.execute<{ variacao_id: string }>(sql`
      update estoques e
         set quantidade = v.quantidade,
             custo_medio = v.custo_medio,
             ultimo_custo = coalesce(v.ultimo_custo, e.ultimo_custo),
             atualizado_em = now()
        from (values ${valores}) as v(variacao_id, quantidade_antes, quantidade, custo_medio, ultimo_custo)
       where e.loja_id = ${mov.lojaId}
         and e.variacao_id = v.variacao_id
         and e.quantidade = v.quantidade_antes
      returning e.variacao_id`);
    if (atualizados.rows.length !== alterados.length) {
      // Não deveria acontecer: os saldos estão travados desde a leitura.
      throw new Error('movimentar: saldo alterado fora da trava');
    }
    return resultados;
  }

  /* ── Consultas ───────────────────────────────────────────────────────── */

  /** Saldo do SKU em cada loja ativa da empresa (para saber se tem na outra loja). */
  async saldos(
    ctx: Contexto,
    variacaoId: string,
  ): Promise<{ variacao: VariacaoRefDto; lojas: SaldoLojaDto[] }> {
    await validarVariacoes(this.banco, ctx.empresaId, [variacaoId], false);
    const refs = await refsVariacoes(this.banco, ctx.empresaId, [variacaoId]);
    const verCusto = podeVerCusto(ctx);
    const linhas = await this.banco
      .select({
        lojaId: lojas.id,
        nome: lojas.nome,
        codigo: lojas.codigo,
        quantidade: estoques.quantidade,
        minimo: estoques.minimo,
        maximo: estoques.maximo,
        localizacao: estoques.localizacao,
        custoMedio: estoques.custoMedio,
        ultimoCusto: estoques.ultimoCusto,
      })
      .from(lojas)
      .leftJoin(estoques, and(eq(estoques.lojaId, lojas.id), eq(estoques.variacaoId, variacaoId)))
      .where(and(eq(lojas.empresaId, ctx.empresaId), eq(lojas.ativo, true)))
      .orderBy(asc(lojas.codigo));
    const custo = (v: string | null) =>
      verCusto && v !== null ? custoParaNumero(custoDoBanco(v)) : null;
    return {
      variacao: refs.get(variacaoId)!,
      lojas: linhas.map((l) => ({
        loja: { id: l.lojaId, nome: l.nome, codigo: l.codigo },
        quantidade: l.quantidade ?? 0,
        minimo: l.minimo,
        maximo: l.maximo,
        localizacao: l.localizacao,
        custoMedio: custo(l.custoMedio ?? '0'),
        ultimoCusto: custo(l.ultimoCusto),
      })),
    };
  }

  /**
   * Mínimo, máximo e localização do SKU na loja ativa. Não mexe no saldo. Se algo mudou, registra
   * na auditoria no mesmo formato da edição em massa (`estoque_minimo_maximo`), com a localização.
   */
  async atualizar(
    ctx: Contexto,
    variacaoId: string,
    dados: AtualizarEstoque,
  ): Promise<{ variacao: VariacaoRefDto; lojas: SaldoLojaDto[] }> {
    const lojaId = exigirLoja(ctx);
    const validadas = await validarVariacoes(this.banco, ctx.empresaId, [variacaoId], false);
    await this.banco.transaction(async (tx) => {
      await tx
        .insert(estoques)
        .values({ empresaId: ctx.empresaId, lojaId, variacaoId })
        .onConflictDoNothing();
      const [atual] = await tx
        .select({
          minimo: estoques.minimo,
          maximo: estoques.maximo,
          localizacao: estoques.localizacao,
        })
        .from(estoques)
        .where(and(eq(estoques.lojaId, lojaId), eq(estoques.variacaoId, variacaoId)))
        .for('update');
      const minimo = dados.minimo !== undefined ? dados.minimo : atual!.minimo;
      const maximo = dados.maximo !== undefined ? dados.maximo : atual!.maximo;
      const localizacao = dados.localizacao !== undefined ? dados.localizacao : atual!.localizacao;
      if (maximo !== null && maximo < (minimo ?? 0)) {
        throw new ErroRegraNegocio(
          'MAXIMO_MENOR_QUE_MINIMO',
          'O máximo não pode ser menor que o mínimo.',
        );
      }
      await tx
        .update(estoques)
        .set({ minimo, maximo, localizacao })
        .where(and(eq(estoques.lojaId, lojaId), eq(estoques.variacaoId, variacaoId)));
      const mudou =
        minimo !== atual!.minimo || maximo !== atual!.maximo || localizacao !== atual!.localizacao;
      if (!mudou) return;
      const sku = validadas.get(variacaoId)!.sku;
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'estoque_minimo_maximo',
        entidadeId: lojaId,
        acao: 'ATUALIZAR',
        antes: {
          itens: [
            {
              sku,
              minimo: atual!.minimo,
              maximo: atual!.maximo,
              localizacao: atual!.localizacao,
            },
          ],
        },
        depois: { itens: [{ sku, minimo, maximo, localizacao }] },
      });
    });
    return this.saldos(ctx, variacaoId);
  }

  /** Extrato do SKU na loja ativa, mais recente primeiro. */
  async extrato(
    ctx: Contexto,
    variacaoId: string,
    filtro: FiltroMovimentacoes,
  ): Promise<Pagina<MovimentacaoDto>> {
    const lojaId = exigirLoja(ctx);
    await validarVariacoes(this.banco, ctx.empresaId, [variacaoId], false);
    const onde = and(eq(movimentacoes.lojaId, lojaId), eq(movimentacoes.variacaoId, variacaoId));
    const [linhas, total] = await Promise.all([
      this.banco
        .select({
          id: movimentacoes.id,
          tipo: movimentacoes.tipo,
          quantidade: movimentacoes.quantidade,
          saldoApos: movimentacoes.saldoApos,
          custoUnitario: movimentacoes.custoUnitario,
          custoMedioApos: movimentacoes.custoMedioApos,
          origemTipo: movimentacoes.origemTipo,
          origemId: movimentacoes.origemId,
          estornaId: movimentacoes.estornaId,
          estornadaPor: estorno.id,
          usuarioId: usuarios.id,
          usuarioNome: usuarios.nome,
          autorizadorId: autorizador.id,
          autorizadorNome: autorizador.nome,
          ocorridoEm: movimentacoes.ocorridoEm,
          entradaNumero: entradas.numero,
          entradaNf: entradas.numeroNf,
          fornecedorNome: sql<
            string | null
          >`coalesce(${fornecedores.nomeFantasia}, ${fornecedores.razaoSocial})`,
          saidaNumero: saidas.numero,
          saidaMotivo: saidas.motivo,
          inventarioNumero: inventarios.numero,
          inventarioOrigem: inventarios.origem,
          vendaNumero: vendas.numero,
          devolucaoNumero: devolucoes.numero,
        })
        .from(movimentacoes)
        .innerJoin(usuarios, eq(usuarios.id, movimentacoes.usuarioId))
        .leftJoin(autorizador, eq(autorizador.id, movimentacoes.autorizadoPor))
        .leftJoin(estorno, eq(estorno.estornaId, movimentacoes.id))
        .leftJoin(
          entradas,
          and(eq(movimentacoes.origemTipo, 'ENTRADA'), eq(entradas.id, movimentacoes.origemId)),
        )
        .leftJoin(fornecedores, eq(fornecedores.id, entradas.fornecedorId))
        .leftJoin(
          saidas,
          and(eq(movimentacoes.origemTipo, 'SAIDA'), eq(saidas.id, movimentacoes.origemId)),
        )
        .leftJoin(
          inventarios,
          and(
            eq(movimentacoes.origemTipo, 'INVENTARIO'),
            eq(inventarios.id, movimentacoes.origemId),
          ),
        )
        .leftJoin(
          vendas,
          and(eq(movimentacoes.origemTipo, 'VENDA'), eq(vendas.id, movimentacoes.origemId)),
        )
        .leftJoin(
          devolucoes,
          and(eq(movimentacoes.origemTipo, 'DEVOLUCAO'), eq(devolucoes.id, movimentacoes.origemId)),
        )
        .where(onde)
        .orderBy(desc(movimentacoes.id))
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco.$count(movimentacoes, onde),
    ]);
    const verCusto = podeVerCusto(ctx);
    return {
      itens: linhas.map((l) => {
        let numero = 0;
        let descricao = '';
        if (l.origemTipo === 'ENTRADA') {
          numero = l.entradaNumero!;
          descricao = [`Entrada ${numero}`, l.entradaNf && `NF ${l.entradaNf}`, l.fornecedorNome]
            .filter(Boolean)
            .join(' · ');
        } else if (l.origemTipo === 'SAIDA') {
          numero = l.saidaNumero!;
          descricao = `Saída ${numero} · ${ROTULOS_MOTIVO_SAIDA[l.saidaMotivo!]}`;
        } else if (l.origemTipo === 'INVENTARIO') {
          numero = l.inventarioNumero!;
          descricao =
            l.inventarioOrigem === 'IMPORTACAO'
              ? `Carga inicial (planilha) · inventário ${numero}`
              : `Inventário ${numero}`;
        } else if (l.origemTipo === 'VENDA') {
          numero = l.vendaNumero!;
          descricao = `Venda ${numero}`;
        } else if (l.origemTipo === 'DEVOLUCAO') {
          numero = l.devolucaoNumero!;
          descricao = `Devolução de cliente ${numero}`;
        }
        if (l.tipo === 'ESTORNO') descricao = `Cancelamento: ${descricao}`;
        return {
          id: l.id,
          tipo: l.tipo,
          quantidade: l.quantidade,
          saldoApos: l.saldoApos,
          custoUnitario: verCusto ? custoParaNumero(custoDoBanco(l.custoUnitario)) : null,
          custoMedioApos: verCusto ? custoParaNumero(custoDoBanco(l.custoMedioApos)) : null,
          origem: { tipo: l.origemTipo, id: l.origemId, numero, descricao },
          estornaId: l.estornaId,
          estornada: l.estornadaPor !== null,
          usuario: { id: l.usuarioId, nome: l.usuarioNome },
          autorizadoPor: l.autorizadorId ? { id: l.autorizadorId, nome: l.autorizadorNome! } : null,
          ocorridoEm: l.ocorridoEm.toISOString(),
        };
      }),
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  /**
   * Conferência (regra E3): o saldo de cada SKU em cada loja precisa ser igual à soma das
   * movimentações e ao saldo registrado na última delas. Lista o que não bate.
   */
  async conferir(ctx: Contexto, executor: Executor = this.banco): Promise<ConferenciaDto> {
    const resultado = await executor.execute<{
      loja_id: string;
      loja_nome: string;
      variacao_id: string;
      quantidade: number;
      soma: string;
      ultimo: number | null;
    }>(sql`
      with conferencia as (
        select e.loja_id, e.variacao_id, e.quantidade,
               coalesce((select sum(m.quantidade) from movimentacoes m
                          where m.loja_id = e.loja_id and m.variacao_id = e.variacao_id), 0) as soma,
               (select m.saldo_apos from movimentacoes m
                 where m.loja_id = e.loja_id and m.variacao_id = e.variacao_id
                 order by m.id desc limit 1) as ultimo
          from estoques e
         where e.empresa_id = ${ctx.empresaId}
      )
      select c.loja_id, l.nome as loja_nome, c.variacao_id, c.quantidade, c.soma, c.ultimo
        from conferencia c
        join lojas l on l.id = c.loja_id
       where c.quantidade <> c.soma or c.quantidade <> coalesce(c.ultimo, 0)
       order by l.nome, c.variacao_id`);
    const [{ total }] = (
      await executor.execute<{ total: number }>(
        sql`select count(*)::int as total from estoques where empresa_id = ${ctx.empresaId}`,
      )
    ).rows as [{ total: number }];
    const refs = await refsVariacoes(
      executor,
      ctx.empresaId,
      resultado.rows.map((r) => r.variacao_id),
    );
    return {
      verificadoEm: new Date().toISOString(),
      saldosVerificados: total,
      divergencias: resultado.rows.map((r) => ({
        loja: { id: r.loja_id, nome: r.loja_nome },
        variacao: refs.get(r.variacao_id)!,
        saldo: r.quantidade,
        somaMovimentacoes: Number(r.soma),
        ultimoSaldoApos: r.ultimo,
      })),
    };
  }
}
