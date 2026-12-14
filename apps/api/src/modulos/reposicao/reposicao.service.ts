import { Inject, Injectable } from '@nestjs/common';
import {
  type AtualizarMinimoMaximo,
  compararPrioridade,
  type CriterioSugestao,
  diasDaMedia,
  diasRestantes,
  type FiltroCatalogo,
  type FiltroListaCompra,
  type FiltroReposicao,
  type FornecedorReposicaoRefDto,
  type GrupoFornecedorReposicaoDto,
  type ItemReposicaoDto,
  type ListaCompraDto,
  type ListaReposicaoDto,
  mediaDiaria,
  type ParametrosReposicaoDto,
  type ResumoReposicaoDto,
  type SituacaoReposicao,
  situacaoReposicao,
  sugestaoCompra,
} from '@loja/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Contexto } from '../../comum/contexto.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import {
  cores,
  estoques,
  fornecedores,
  marcas,
  materiais,
  produtos,
  produtosFornecedores,
  variacoes,
  vendas,
  vendasItens,
} from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { exigirLoja, podeVerCusto, refsVariacoes, validarVariacoes } from '../estoque/comum.js';
import { custoDoBanco, custoParaNumero } from '../estoque/custo.js';
import { EmpresaService } from '../organizacao/empresa.service.js';
import { cat, condicoesCatalogo, tp, VARIACAO_ID } from '../produtos/consultas.js';

/** SKU em alerta (regra R2) com os números da sugestão já calculados. */
interface Candidato {
  id: string;
  sku: string;
  produtoId: string;
  saldo: number;
  minimo: number | null;
  maximo: number | null;
  ultimoCusto: string | null;
  vendidos: number;
  diasDesde: number | null;
  fornecedorId: string | null;
  saldoOutrasLojas: number;
  situacao: SituacaoReposicao;
  dias: number;
  diasRestantes: number | null;
  sugestao: number;
  criterio: CriterioSugestao;
}

type FiltroCandidatos = Pick<
  FiltroReposicao,
  'categoriaId' | 'modeloAparelhoId' | 'busca' | 'fornecedorId' | 'comSugestao'
>;

/** Regra R2 em SQL (precisa das junções de `estoques`, `variacoes` e `produtos`). */
const EM_ALERTA = sql`${variacoes.ativo} and ${produtos.ativo}
  and coalesce(${estoques.maximo}, 1) <> 0
  and (${estoques.quantidade} <= 0
       or (${estoques.minimo} > 0 and ${estoques.quantidade} <= ${estoques.minimo}))`;

@Injectable()
export class ReposicaoService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly empresa: EmpresaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  private async parametros(ctx: Contexto): Promise<ParametrosReposicaoDto> {
    const cfg = await this.empresa.configuracoes(this.banco, ctx.empresaId);
    return { diasCobertura: cfg.diasCoberturaReposicao, janelaDias: cfg.janelaMediaVendasDias };
  }

  /** Quantos itens da loja ativa estão sem estoque e com estoque baixo (para o menu). */
  async resumo(ctx: Contexto): Promise<ResumoReposicaoDto> {
    if (!ctx.lojaId) return { semEstoque: 0, baixo: 0 };
    const [linha] = await this.banco
      .select({
        semEstoque: sql<number>`count(*) filter (where ${estoques.quantidade} <= 0)::int`,
        baixo: sql<number>`count(*) filter (where ${estoques.quantidade} > 0)::int`,
      })
      .from(estoques)
      .innerJoin(variacoes, eq(variacoes.id, estoques.variacaoId))
      .innerJoin(produtos, eq(produtos.id, variacoes.produtoId))
      .where(
        and(eq(estoques.empresaId, ctx.empresaId), eq(estoques.lojaId, ctx.lojaId), EM_ALERTA),
      );
    return linha!;
  }

  /** Painel: itens sem estoque ou com estoque baixo, do mais urgente ao menos (R4). */
  async listar(ctx: Contexto, filtro: FiltroReposicao): Promise<ListaReposicaoDto> {
    const lojaId = exigirLoja(ctx);
    const parametros = await this.parametros(ctx);
    const todos = await this.candidatos(this.banco, ctx, lojaId, parametros, filtro);
    const resumo: ResumoReposicaoDto = {
      semEstoque: todos.filter((c) => c.situacao === 'SEM_ESTOQUE').length,
      baixo: todos.filter((c) => c.situacao === 'BAIXO').length,
    };
    const filtrados = (
      filtro.situacao ? todos.filter((c) => c.situacao === filtro.situacao) : todos
    ).sort((a, b) =>
      compararPrioridade(
        { sku: a.sku, diasRestantes: a.diasRestantes, vendidos: a.vendidos, dias: a.dias },
        { sku: b.sku, diasRestantes: b.diasRestantes, vendidos: b.vendidos, dias: b.dias },
      ),
    );
    const inicio = (filtro.pagina - 1) * filtro.porPagina;
    const pagina = filtrados.slice(inicio, inicio + filtro.porPagina);
    return {
      itens: await this.paraDtos(ctx, pagina),
      total: filtrados.length,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
      resumo,
      parametros,
    };
  }

  /** Itens com quantidade sugerida, agrupados pelo fornecedor (para montar os pedidos). */
  async fornecedores(ctx: Contexto): Promise<GrupoFornecedorReposicaoDto[]> {
    const lojaId = exigirLoja(ctx);
    const parametros = await this.parametros(ctx);
    const itens = await this.candidatos(this.banco, ctx, lojaId, parametros, {
      comSugestao: true,
    });
    const verCusto = podeVerCusto(ctx);
    const grupos = new Map<string | null, Candidato[]>();
    for (const c of itens) grupos.set(c.fornecedorId, [...(grupos.get(c.fornecedorId) ?? []), c]);
    const nomes = await this.fornecedoresPorId(ctx, [...grupos.keys()]);
    return [...grupos.entries()]
      .map(([id, lista]) => {
        const comCusto = lista.filter((c) => c.ultimoCusto !== null);
        return {
          fornecedor: id ? nomes.get(id)! : null,
          itens: lista.length,
          unidades: lista.reduce((s, c) => s + c.sugestao, 0),
          valorEstimado: verCusto
            ? Math.round(comCusto.reduce((s, c) => s + valorEstimado(c), 0))
            : null,
          itensSemCusto: verCusto ? lista.length - comCusto.length : 0,
        };
      })
      .sort((a, b) => {
        if (!a.fornecedor) return 1;
        if (!b.fornecedor) return -1;
        return a.fornecedor.nome.localeCompare(b.fornecedor.nome, 'pt-BR');
      });
  }

  /** Lista de compra de um fornecedor: todos os itens com quantidade sugerida, por nome. */
  async listaCompra(ctx: Contexto, filtro: FiltroListaCompra): Promise<ListaCompraDto> {
    const lojaId = exigirLoja(ctx);
    const parametros = await this.parametros(ctx);
    const itens = await this.candidatos(this.banco, ctx, lojaId, parametros, {
      fornecedorId: filtro.fornecedorId,
      comSugestao: true,
    });
    const dtos = await this.paraDtos(ctx, itens);
    dtos.sort(
      (a, b) =>
        a.variacao.descricao.localeCompare(b.variacao.descricao, 'pt-BR') ||
        a.variacao.sku.localeCompare(b.variacao.sku),
    );
    const fornecedor =
      filtro.fornecedorId === 'NENHUM'
        ? null
        : ((await this.fornecedoresPorId(ctx, [filtro.fornecedorId])).get(filtro.fornecedorId) ??
          null);
    return { fornecedor, itens: dtos, parametros };
  }

  /**
   * Regra R1: mínimo e máximo de vários SKUs na loja ativa. Grava só o que mudou, numa
   * transação, e registra na auditoria quem mudou o quê.
   */
  async atualizarMinimoMaximo(
    ctx: Contexto,
    dados: AtualizarMinimoMaximo,
  ): Promise<{ alterados: number }> {
    const lojaId = exigirLoja(ctx);
    // Mesma ordem das travas do estoque (por SKU), para não travar em círculo com uma venda.
    const itens = [...dados.itens].sort((a, b) => (a.variacaoId < b.variacaoId ? -1 : 1));
    const ids = itens.map((i) => i.variacaoId);
    return this.banco.transaction(async (tx) => {
      const validadas = await validarVariacoes(tx, ctx.empresaId, ids, false);
      const atuais = new Map(
        (
          await tx
            .select({
              variacaoId: estoques.variacaoId,
              minimo: estoques.minimo,
              maximo: estoques.maximo,
            })
            .from(estoques)
            .where(and(eq(estoques.lojaId, lojaId), inArray(estoques.variacaoId, ids)))
            .orderBy(asc(estoques.variacaoId))
            .for('update')
        ).map((l) => [l.variacaoId, l]),
      );
      const alterados = itens.filter((i) => {
        const atual = atuais.get(i.variacaoId);
        return (atual?.minimo ?? null) !== i.minimo || (atual?.maximo ?? null) !== i.maximo;
      });
      if (alterados.length === 0) return { alterados: 0 };
      await tx
        .insert(estoques)
        .values(
          alterados.map((i) => ({
            empresaId: ctx.empresaId,
            lojaId,
            variacaoId: i.variacaoId,
            minimo: i.minimo,
            maximo: i.maximo,
          })),
        )
        .onConflictDoUpdate({
          target: [estoques.lojaId, estoques.variacaoId],
          set: {
            minimo: sql`excluded.minimo`,
            maximo: sql`excluded.maximo`,
            atualizadoEm: sql`now()`,
          },
        });
      const sku = (id: string) => validadas.get(id)!.sku;
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'estoque_minimo_maximo',
        entidadeId: lojaId,
        acao: 'ATUALIZAR',
        antes: {
          itens: alterados.map((i) => ({
            sku: sku(i.variacaoId),
            minimo: atuais.get(i.variacaoId)?.minimo ?? null,
            maximo: atuais.get(i.variacaoId)?.maximo ?? null,
          })),
        },
        depois: {
          itens: alterados.map((i) => ({
            sku: sku(i.variacaoId),
            minimo: i.minimo,
            maximo: i.maximo,
          })),
        },
      });
      return { alterados: alterados.length };
    });
  }

  /* ── Consulta ────────────────────────────────────────────────────────── */

  /**
   * SKUs em alerta na loja, com vendas da janela e fornecedor, já com sugestão e prioridade.
   * Tudo vem do saldo e das vendas no momento da consulta: o painel acompanha cada movimentação.
   */
  private async candidatos(
    executor: Executor,
    ctx: Contexto,
    lojaId: string,
    parametros: ParametrosReposicaoDto,
    filtro: FiltroCandidatos,
  ): Promise<Candidato[]> {
    const vendidosJanela = executor.$with('vendidos_janela').as(
      executor
        .select({
          variacaoId: vendasItens.variacaoId,
          // Vendidos na janela menos o que os clientes devolveram nela (Fase 7).
          vendidos: sql<number>`greatest(sum(${vendasItens.quantidade}) - coalesce((
            select sum(di.quantidade) from devolucoes_itens di
              join devolucoes d on d.id = di.devolucao_id
             where di.variacao_id = ${vendasItens.variacaoId} and d.loja_id = ${lojaId}
               and d.status = 'CONFIRMADA'
               and d.criado_em >= now() - make_interval(days => ${parametros.janelaDias}::int)
          ), 0), 0)::int`.as('vendidos'),
        })
        .from(vendasItens)
        .innerJoin(vendas, eq(vendas.id, vendasItens.vendaId))
        .where(
          and(
            eq(vendas.lojaId, lojaId),
            eq(vendas.status, 'FINALIZADA'),
            sql`${vendas.criadoEm} >= now() - make_interval(days => ${parametros.janelaDias}::int)`,
          ),
        )
        .groupBy(vendasItens.variacaoId),
    );
    const filtroCatalogo: FiltroCatalogo = {
      pagina: 1,
      porPagina: 1,
      ativo: true,
      categoriaId: filtro.categoriaId,
      modeloAparelhoId: filtro.modeloAparelhoId,
      busca: filtro.busca,
    };
    const linhas = await executor
      .with(vendidosJanela)
      .select({
        id: variacoes.id,
        sku: variacoes.sku,
        produtoId: produtos.id,
        saldo: estoques.quantidade,
        minimo: estoques.minimo,
        maximo: estoques.maximo,
        ultimoCusto: estoques.ultimoCusto,
        vendidos: sql<number>`coalesce(${vendidosJanela.vendidos}, 0)`,
        // Dias desde que o item chegou na loja (primeira movimentação), para a média de item novo.
        diasDesde: sql<number | null>`(
          select greatest(1, ceil(extract(epoch from now() - m.ocorrido_em) / 86400))::int
            from movimentacoes m
           where m.loja_id = ${lojaId} and m.variacao_id = ${VARIACAO_ID}
           order by m.id limit 1)`,
        // Principal do produto; sem principal, o da última entrada confirmada do item nesta loja.
        fornecedorId: sql<string | null>`coalesce(
          (select pf.fornecedor_id from produtos_fornecedores pf
            where pf.produto_id = ${produtos.id} and pf.principal),
          (select en.fornecedor_id
             from entradas_itens ei join entradas en on en.id = ei.entrada_id
            where ei.variacao_id = ${VARIACAO_ID} and en.loja_id = ${lojaId}
              and en.status = 'CONFIRMADA' and en.fornecedor_id is not null
            order by en.criado_em desc, en.id desc limit 1))`,
        saldoOutrasLojas: sql<number>`(
          select coalesce(sum(o.quantidade), 0)::int
            from estoques o join lojas lj on lj.id = o.loja_id
           where o.variacao_id = ${VARIACAO_ID} and o.loja_id <> ${lojaId}
             and lj.ativo and o.quantidade > 0)`,
      })
      .from(variacoes)
      .innerJoin(produtos, eq(produtos.id, variacoes.produtoId))
      .innerJoin(cat, eq(cat.id, produtos.categoriaId))
      .leftJoin(tp, eq(tp.id, produtos.tipoId))
      .leftJoin(marcas, eq(marcas.id, produtos.marcaId))
      .leftJoin(materiais, eq(materiais.id, produtos.materialId))
      .leftJoin(cores, eq(cores.id, variacoes.corId))
      .innerJoin(estoques, and(eq(estoques.variacaoId, variacoes.id), eq(estoques.lojaId, lojaId)))
      .leftJoin(vendidosJanela, eq(vendidosJanela.variacaoId, variacoes.id))
      .where(and(...condicoesCatalogo(ctx.empresaId, filtroCatalogo), EM_ALERTA));

    return linhas
      .map((l): Candidato => {
        const dias = diasDaMedia(parametros.janelaDias, l.diasDesde);
        const sugestao = sugestaoCompra(
          { saldo: l.saldo, minimo: l.minimo, maximo: l.maximo, vendidos: l.vendidos, dias },
          parametros.diasCobertura,
        );
        return {
          ...l,
          situacao: situacaoReposicao(l.saldo, l.minimo, l.maximo)!,
          dias,
          diasRestantes: diasRestantes(l.saldo, l.vendidos, dias),
          sugestao: sugestao.quantidade,
          criterio: sugestao.criterio,
        };
      })
      .filter((c) => {
        if (filtro.fornecedorId === 'NENHUM' && c.fornecedorId !== null) return false;
        if (
          filtro.fornecedorId &&
          filtro.fornecedorId !== 'NENHUM' &&
          c.fornecedorId !== filtro.fornecedorId
        ) {
          return false;
        }
        return !filtro.comSugestao || c.sugestao > 0;
      });
  }

  private async fornecedoresPorId(
    ctx: Contexto,
    ids: (string | null)[],
  ): Promise<Map<string, FornecedorReposicaoRefDto>> {
    const validos = ids.filter((id): id is string => id !== null);
    if (validos.length === 0) return new Map();
    // Contato do fornecedor só para quem cuida do cadastro (o vendedor vê só o nome).
    const verContato = ctx.permissoes.has('cadastros.gerenciar');
    const linhas = await this.banco
      .select({
        id: fornecedores.id,
        nome: sql<string>`coalesce(${fornecedores.nomeFantasia}, ${fornecedores.razaoSocial})`,
        telefone: fornecedores.telefone,
        whatsapp: fornecedores.whatsapp,
        email: fornecedores.email,
      })
      .from(fornecedores)
      .where(and(eq(fornecedores.empresaId, ctx.empresaId), inArray(fornecedores.id, validos)));
    return new Map(
      linhas.map((l) => [
        l.id,
        verContato ? l : { ...l, telefone: null, whatsapp: null, email: null },
      ]),
    );
  }

  private async paraDtos(ctx: Contexto, itens: Candidato[]): Promise<ItemReposicaoDto[]> {
    if (itens.length === 0) return [];
    const refs = await refsVariacoes(
      this.banco,
      ctx.empresaId,
      itens.map((c) => c.id),
    );
    const nomes = await this.fornecedoresPorId(
      ctx,
      itens.map((c) => c.fornecedorId),
    );
    const codigos = new Map(
      (
        await this.banco
          .select({
            produtoId: produtosFornecedores.produtoId,
            fornecedorId: produtosFornecedores.fornecedorId,
            codigo: produtosFornecedores.codigoFornecedor,
          })
          .from(produtosFornecedores)
          .where(
            inArray(
              produtosFornecedores.produtoId,
              itens.map((c) => c.produtoId),
            ),
          )
      ).map((l) => [`${l.produtoId}:${l.fornecedorId}`, l.codigo]),
    );
    const verCusto = podeVerCusto(ctx);
    return itens.map((c) => ({
      variacao: refs.get(c.id)!,
      situacao: c.situacao,
      saldo: c.saldo,
      minimo: c.minimo,
      maximo: c.maximo,
      vendidos: c.vendidos,
      diasMedia: c.dias,
      mediaDiaria: mediaDiaria(c.vendidos, c.dias),
      diasRestantes: c.diasRestantes,
      sugestao: c.sugestao,
      criterio: c.criterio,
      fornecedor: c.fornecedorId ? (nomes.get(c.fornecedorId) ?? null) : null,
      codigoFornecedor: c.fornecedorId
        ? (codigos.get(`${c.produtoId}:${c.fornecedorId}`) ?? null)
        : null,
      saldoOutrasLojas: c.saldoOutrasLojas,
      ultimoCusto:
        verCusto && c.ultimoCusto !== null ? custoParaNumero(custoDoBanco(c.ultimoCusto)) : null,
    }));
  }
}

/** Sugestão × último custo, em centavos (com as casas do custo; arredondar no total). */
function valorEstimado(c: Candidato): number {
  return c.ultimoCusto === null ? 0 : custoParaNumero(custoDoBanco(c.ultimoCusto)) * c.sugestao;
}
