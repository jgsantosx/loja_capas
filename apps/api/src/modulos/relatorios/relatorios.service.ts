import { Inject, Injectable } from '@nestjs/common';
import {
  type Agrupamento,
  type AparelhoRelatorioDto,
  compararLinhasMovimento,
  type ComprasFornecedorDto,
  type EstoqueParadoDto,
  type FiltroEstoqueParado,
  type FiltroItensRelatorio,
  type FiltroRanking,
  type FiltroRelatorio,
  type FiltroVendasPeriodo,
  fimDoGrupo,
  type GrupoParadoDto,
  type LinhaMovimentoDto,
  type LinhaRankingDto,
  type MotivoSaida,
  type MovimentoEstoqueDto,
  type OrdemRanking,
  type Periodo,
  type PerdasDto,
  type QuantidadeCustoDto,
  type RankingDto,
  type ResumoRelatorioDto,
  type TipoAparelhoRelatorio,
  type TipoLinhaMovimento,
  type TotaisVendasDto,
  type VendasPeriodoDto,
} from '@loja/shared';
import { and, eq, type SQL, sql } from 'drizzle-orm';
import type { Contexto } from '../../comum/contexto.js';
import { BANCO, type Banco } from '../../db/banco.js';
import { produtos, variacoes } from '../../db/schema/index.js';
import { exigirLoja, refsVariacoes } from '../estoque/comum.js';
import { EmpresaService } from '../organizacao/empresa.service.js';
import { condicoesCatalogo } from '../produtos/consultas.js';

/*
 * Relatórios (Fase 6): consultas de leitura sobre o histórico, na loja ativa.
 * - Resultados (vendas, lucro, perdas, compras) contam só documentos que continuam valendo.
 * - O movimento do estoque soma as movimentações na data em que aconteceram (cancelamentos
 *   inclusive), então saldo inicial + movimento = saldo final.
 * - Devoluções (Fase 7) entram nos resultados como itens negativos na data em que foram feitas.
 * O custo de cada linha é arredondado para o centavo antes de somar (`round(q × custo)`), para
 * que qualquer agrupamento (dia, categoria, SKU) some exatamente o mesmo total.
 */

type Linha = Record<string, unknown>;

const num = (v: unknown) => Number(v ?? 0);

/** Período em instantes: do começo do dia `de` ao fim do dia `ate`, no fuso da empresa. */
interface Intervalo {
  inicio: SQL;
  fim: SQL;
  fuso: string;
}

/** Totais de vendas sobre os itens `i` (ver `itensVendidos`), já menos as devoluções. */
const TOTAIS_VENDAS = sql.raw(`count(distinct i.venda_id)::int as vendas,
  coalesce(sum(i.quantidade), 0)::bigint as unidades,
  coalesce(sum(i.quantidade::bigint * i.preco_unitario) filter (where not i.devolucao), 0)::bigint
    as bruto,
  coalesce(sum(i.desconto_item + i.desconto_rateado) filter (where not i.devolucao), 0)::bigint
    as descontos,
  coalesce(-sum(i.total) filter (where i.devolucao), 0)::bigint as devolucoes,
  coalesce(-sum(i.quantidade) filter (where i.devolucao), 0)::bigint as unidades_devolvidas,
  coalesce(sum(i.total), 0)::bigint as faturamento,
  coalesce(sum(i.custo), 0)::bigint as custo,
  coalesce(sum(i.quantidade) filter (where not i.devolucao and i.custo_unitario = 0), 0)::bigint
    as unidades_sem_custo`);

function paraTotais(l: Linha): TotaisVendasDto {
  const faturamento = num(l.faturamento);
  const custo = num(l.custo);
  return {
    vendas: num(l.vendas),
    unidades: num(l.unidades),
    bruto: num(l.bruto),
    descontos: num(l.descontos),
    devolucoes: num(l.devolucoes),
    unidadesDevolvidas: num(l.unidades_devolvidas),
    faturamento,
    custo,
    lucroBruto: faturamento - custo,
    unidadesSemCusto: num(l.unidades_sem_custo),
  };
}

function somarTotais(lista: TotaisVendasDto[]): TotaisVendasDto {
  const zero: TotaisVendasDto = {
    vendas: 0,
    unidades: 0,
    bruto: 0,
    descontos: 0,
    devolucoes: 0,
    unidadesDevolvidas: 0,
    faturamento: 0,
    custo: 0,
    lucroBruto: 0,
    unidadesSemCusto: 0,
  };
  return lista.reduce(
    (a, t) => ({
      vendas: a.vendas + t.vendas,
      unidades: a.unidades + t.unidades,
      bruto: a.bruto + t.bruto,
      descontos: a.descontos + t.descontos,
      devolucoes: a.devolucoes + t.devolucoes,
      unidadesDevolvidas: a.unidadesDevolvidas + t.unidadesDevolvidas,
      faturamento: a.faturamento + t.faturamento,
      custo: a.custo + t.custo,
      lucroBruto: a.lucroBruto + t.lucroBruto,
      unidadesSemCusto: a.unidadesSemCusto + t.unidadesSemCusto,
    }),
    zero,
  );
}

/** `date_trunc` do PostgreSQL para cada agrupamento. */
const UNIDADE: Record<Agrupamento, string> = { DIA: 'day', SEMANA: 'week', MES: 'month' };

/** Ordem do ranking (lista fechada: vai direto no SQL). */
const ORDEM_RANKING: Record<OrdemRanking, { ordem: string; filtro: string }> = {
  VENDIDOS: { ordem: 'vendidos desc, faturamento desc', filtro: 'vendidos > 0' },
  FATURAMENTO: { ordem: 'faturamento desc, vendidos desc', filtro: 'vendidos > 0' },
  LUCRO: { ordem: 'faturamento - custo desc, faturamento desc', filtro: 'vendidos > 0' },
  SAIDA_TOTAL: { ordem: 'vendidos + saidas desc, vendidos desc', filtro: 'vendidos + saidas > 0' },
  PERDAS: { ordem: 'perdas desc, vendidos desc', filtro: 'perdas > 0' },
};

/** Regra R2 (a mesma do painel de reposição) sobre `e` (estoques), `va` e `p`. */
const EM_ALERTA = sql.raw(`va.ativo and p.ativo and coalesce(e.maximo, 1) <> 0
  and (e.quantidade <= 0 or (e.minimo > 0 and e.quantidade <= e.minimo))`);

@Injectable()
export class RelatoriosService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly empresa: EmpresaService,
  ) {}

  /* ── Resumo ──────────────────────────────────────────────────────────── */

  async resumo(ctx: Contexto, filtro: FiltroRelatorio): Promise<ResumoRelatorioDto> {
    const lojaId = exigirLoja(ctx);
    const periodo = await this.intervalo(ctx, filtro);
    const skus = this.skusDoFiltro(ctx, filtro);
    const [vendas, canceladas, perdas, estoque, catalogo] = await Promise.all([
      this.linhas(sql`with i as (${this.itensVendidos(lojaId, periodo, skus)})
        select ${TOTAIS_VENDAS} from i`),
      this.linhas(sql`with i as (${this.itensVendidos(lojaId, periodo, skus, 'CANCELADA')})
        select count(distinct i.venda_id)::int as vendas, coalesce(sum(i.total), 0)::bigint as valor
        from i`),
      this.perdas(lojaId, periodo, skus),
      this.linhas(sql`
        select count(*) filter (where e.quantidade > 0)::int as skus_com_saldo,
               coalesce(sum(e.quantidade) filter (where e.quantidade > 0), 0)::bigint as unidades,
               coalesce(sum(round(e.quantidade * e.custo_medio)) filter (where e.quantidade > 0), 0)::bigint
                 as valor_custo,
               coalesce(sum(e.quantidade::bigint * coalesce(va.preco_venda, p.preco_venda))
                 filter (where e.quantidade > 0), 0)::bigint as valor_venda,
               count(*) filter (where e.quantidade > 0 and e.custo_medio = 0)::int as skus_sem_custo,
               count(*) filter (where e.quantidade < 0)::int as skus_negativos,
               coalesce(sum(e.quantidade) filter (where e.quantidade < 0), 0)::bigint
                 as unidades_negativas,
               count(*) filter (where ${EM_ALERTA} and e.quantidade <= 0)::int as sem_estoque,
               count(*) filter (where ${EM_ALERTA} and e.quantidade > 0)::int as baixo
          from estoques e
          join variacoes va on va.id = e.variacao_id
          join produtos p on p.id = va.produto_id
         where e.loja_id = ${lojaId} ${this.naLista(sql.raw('e.variacao_id'), skus)}`),
      this.linhas(sql`
        select count(distinct p.id)::int as produtos, count(*)::int as skus
          from variacoes va join produtos p on p.id = va.produto_id
         where va.empresa_id = ${ctx.empresaId} and va.ativo and p.ativo
           ${this.naLista(sql.raw('va.id'), skus)}`),
    ]);
    const e = estoque[0]!;
    return {
      periodo: { de: filtro.de, ate: filtro.ate },
      vendas: {
        ...paraTotais(vendas[0]!),
        canceladas: num(canceladas[0]!.vendas),
        valorCancelado: num(canceladas[0]!.valor),
      },
      perdas,
      estoque: {
        produtos: num(catalogo[0]!.produtos),
        skus: num(catalogo[0]!.skus),
        skusComSaldo: num(e.skus_com_saldo),
        unidades: num(e.unidades),
        valorCusto: num(e.valor_custo),
        valorVenda: num(e.valor_venda),
        skusSemCusto: num(e.skus_sem_custo),
        skusNegativos: num(e.skus_negativos),
        unidadesNegativas: num(e.unidades_negativas),
        semEstoque: num(e.sem_estoque),
        baixo: num(e.baixo),
      },
    };
  }

  /**
   * Avaria e perda (saídas que continuam valendo), itens devolvidos com defeito e diferenças
   * dos inventários manuais.
   */
  private async perdas(lojaId: string, periodo: Intervalo, skus: SQL | null): Promise<PerdasDto> {
    const linhas = await this.linhas(sql`
      select x.tipo, sum(x.unidades)::bigint as unidades, sum(x.custo)::bigint as custo
        from (
          select case when m.origem_tipo = 'SAIDA' then s.motivo
                      when m.quantidade < 0 then 'FALTA' else 'SOBRA' end as tipo,
                 abs(m.quantidade) as unidades,
                 round(abs(m.quantidade) * m.custo_unitario) as custo
            from movimentacoes m
            left join saidas s on m.origem_tipo = 'SAIDA' and s.id = m.origem_id
            left join inventarios inv on m.origem_tipo = 'INVENTARIO' and inv.id = m.origem_id
           where m.loja_id = ${lojaId}
             and m.ocorrido_em >= ${periodo.inicio} and m.ocorrido_em < ${periodo.fim}
             and ((m.tipo = 'SAIDA' and s.status = 'CONFIRMADA' and s.motivo in ('AVARIA', 'PERDA'))
                  or (m.tipo = 'AJUSTE' and inv.origem = 'MANUAL'))
             ${this.naLista(sql.raw('m.variacao_id'), skus)}
          union all
          select 'DEFEITO', di.quantidade, round(di.quantidade * di.custo_unitario)
            from devolucoes_itens di join devolucoes d on d.id = di.devolucao_id
           where d.loja_id = ${lojaId} and d.status = 'CONFIRMADA' and di.destino = 'DEFEITO'
             and d.criado_em >= ${periodo.inicio} and d.criado_em < ${periodo.fim}
             ${this.naLista(sql.raw('di.variacao_id'), skus)}
        ) x
       group by x.tipo`);
    const de = (tipo: string): QuantidadeCustoDto => {
      const l = linhas.find((x) => x.tipo === tipo);
      return { unidades: num(l?.unidades), custo: num(l?.custo) };
    };
    const avaria = de('AVARIA');
    const perda = de('PERDA');
    const devolucoesDefeito = de('DEFEITO');
    const faltasInventario = de('FALTA');
    const partes = [avaria, perda, devolucoesDefeito, faltasInventario];
    return {
      avaria,
      perda,
      devolucoesDefeito,
      faltasInventario,
      total: {
        unidades: partes.reduce((a, p) => a + p.unidades, 0),
        custo: partes.reduce((a, p) => a + p.custo, 0),
      },
      sobrasInventario: de('SOBRA'),
    };
  }

  /* ── Vendas por período ──────────────────────────────────────────────── */

  async vendas(ctx: Contexto, filtro: FiltroVendasPeriodo): Promise<VendasPeriodoDto> {
    const lojaId = exigirLoja(ctx);
    const periodo = await this.intervalo(ctx, filtro);
    const skus = this.skusDoFiltro(ctx, filtro);
    const unidade = UNIDADE[filtro.agrupar];
    const itens = this.itensVendidos(lojaId, periodo, skus);
    const [grupos, porCategoria] = await Promise.all([
      this.linhas(sql`
        with g as (
          select generate_series(date_trunc(${unidade}, ${filtro.de}::date::timestamp),
                                 date_trunc(${unidade}, ${filtro.ate}::date::timestamp),
                                 ${`1 ${unidade}`}::interval)::date as inicio
        ),
        i as (
          select date_trunc(${unidade}, x.criado_em at time zone ${periodo.fuso})::date as inicio, x.*
            from (${itens}) x
        )
        select g.inicio::text as inicio, ${TOTAIS_VENDAS}
          from g left join i on i.inicio = g.inicio
         group by g.inicio
         order by g.inicio`),
      this.linhas(sql`
        with i as (${itens})
        select c.id, c.nome, ${TOTAIS_VENDAS}
          from i
          join variacoes va on va.id = i.variacao_id
          join produtos p on p.id = va.produto_id
          join categorias c on c.id = p.categoria_id
         group by c.id, c.nome
         order by faturamento desc, c.nome`),
    ]);
    const lista = grupos.map((l) => {
      const inicio = String(l.inicio);
      const fim = fimDoGrupo(inicio, filtro.agrupar);
      return {
        inicio: inicio < filtro.de ? filtro.de : inicio,
        fim: fim > filtro.ate ? filtro.ate : fim,
        ...paraTotais(l),
      };
    });
    return {
      agrupar: filtro.agrupar,
      grupos: lista,
      total: somarTotais(lista),
      porCategoria: porCategoria.map((l) => ({
        categoria: { id: String(l.id), nome: String(l.nome) },
        ...paraTotais(l),
      })),
    };
  }

  /* ── Ranking de produtos ─────────────────────────────────────────────── */

  async ranking(ctx: Contexto, filtro: FiltroRanking): Promise<RankingDto> {
    const lojaId = exigirLoja(ctx);
    const periodo = await this.intervalo(ctx, filtro);
    const skus = this.skusDoFiltro(ctx, filtro);
    const naLista = (coluna: string) => this.naLista(sql.raw(coluna), skus);
    const noPeriodo = sql`m.loja_id = ${lojaId}
      and m.ocorrido_em >= ${periodo.inicio} and m.ocorrido_em < ${periodo.fim}`;
    const { ordem, filtro: comValor } = ORDEM_RANKING[filtro.ordem];
    const porProduto = filtro.agrupar === 'PRODUTO';
    const consulta = sql`
      with fatos as (
        select i.variacao_id, i.quantidade as vendidos, i.total as faturamento,
               i.custo, 0 as saidas, i.perda as perdas
          from (${this.itensVendidos(lojaId, periodo, skus)}) i
        union all
        select m.variacao_id, 0, 0, 0, -m.quantidade,
               case when s.motivo in ('AVARIA', 'PERDA') then -m.quantidade else 0 end
          from movimentacoes m join saidas s on s.id = m.origem_id
         where m.origem_tipo = 'SAIDA' and m.tipo = 'SAIDA' and s.status = 'CONFIRMADA'
           and ${noPeriodo} ${naLista('m.variacao_id')}
        union all
        select m.variacao_id, 0, 0, 0, 0, -m.quantidade
          from movimentacoes m join inventarios inv on inv.id = m.origem_id
         where m.origem_tipo = 'INVENTARIO' and m.tipo = 'AJUSTE' and m.quantidade < 0
           and inv.origem = 'MANUAL' and ${noPeriodo} ${naLista('m.variacao_id')}
      ),
      por_sku as (
        select f.variacao_id, va.produto_id,
               sum(f.vendidos)::bigint as vendidos, sum(f.faturamento)::bigint as faturamento,
               sum(f.custo)::bigint as custo, sum(f.saidas)::bigint as saidas,
               sum(f.perdas)::bigint as perdas
          from fatos f join variacoes va on va.id = f.variacao_id
         group by f.variacao_id, va.produto_id
      ),
      linhas as (
        ${
          porProduto
            ? sql`select ps.produto_id as chave, ps.produto_id, count(*)::int as skus,
                     sum(ps.vendidos) as vendidos, sum(ps.faturamento) as faturamento,
                     sum(ps.custo) as custo, sum(ps.saidas) as saidas, sum(ps.perdas) as perdas,
                     (select coalesce(sum(e.quantidade), 0)
                        from estoques e join variacoes va on va.id = e.variacao_id
                       where e.loja_id = ${lojaId} and va.produto_id = ps.produto_id
                         ${naLista('e.variacao_id')}) as saldo
                from por_sku ps group by ps.produto_id`
            : sql`select ps.variacao_id as chave, ps.produto_id, 1 as skus, ps.vendidos,
                     ps.faturamento, ps.custo, ps.saidas, ps.perdas,
                     coalesce((select e.quantidade from estoques e
                                where e.loja_id = ${lojaId} and e.variacao_id = ps.variacao_id), 0)
                       as saldo
                from por_sku ps`
        }
      ),
      filtradas as (
        select l.*, p.nome as produto_nome
          from linhas l join produtos p on p.id = l.produto_id
         where ${sql.raw(comValor)}
      )`;
    const [linhas, contagem] = await Promise.all([
      this.linhas(sql`${consulta}
        select * from filtradas
         order by ${sql.raw(ordem)}, produto_nome, chave
         limit ${filtro.porPagina} offset ${(filtro.pagina - 1) * filtro.porPagina}`),
      this.linhas(sql`${consulta} select count(*)::int as total from filtradas`),
    ]);
    const refs = porProduto
      ? new Map()
      : await refsVariacoes(
          this.banco,
          ctx.empresaId,
          linhas.map((l) => String(l.chave)),
        );
    return {
      itens: linhas.map((l): LinhaRankingDto => {
        const vendidos = num(l.vendidos);
        const saidas = num(l.saidas);
        const faturamento = num(l.faturamento);
        const custo = num(l.custo);
        return {
          variacao: porProduto ? null : refs.get(String(l.chave))!,
          produto: { id: String(l.produto_id), nome: String(l.produto_nome) },
          skus: num(l.skus),
          vendidos,
          faturamento,
          custo,
          lucroBruto: faturamento - custo,
          saidasManuais: saidas,
          saidaTotal: vendidos + saidas,
          perdas: num(l.perdas),
          saldo: num(l.saldo),
        };
      }),
      total: num(contagem[0]!.total),
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  /* ── Estoque parado ──────────────────────────────────────────────────── */

  async estoqueParado(ctx: Contexto, filtro: FiltroEstoqueParado): Promise<EstoqueParadoDto> {
    const lojaId = exigirLoja(ctx);
    const skus = this.skusDoFiltro(ctx, filtro);
    // Itens com saldo e sem venda há `dias` (ou, se nunca venderam, que chegaram há `dias`).
    const parados = sql`parados as (
      select b.*, floor(extract(epoch from now() - coalesce(b.ultima_venda, b.chegada)) / 86400)::int
               as dias_parado
        from (
          select e.variacao_id, e.quantidade as saldo,
                 round(e.quantidade * e.custo_medio) as valor_custo,
                 e.quantidade::bigint * coalesce(va.preco_venda, p.preco_venda) as valor_venda,
                 va.ativo and p.ativo as ativo,
                 (select max(v.criado_em) from vendas_itens vi join vendas v on v.id = vi.venda_id
                   where vi.variacao_id = e.variacao_id and v.loja_id = ${lojaId}
                     and v.status = 'FINALIZADA') as ultima_venda,
                 (select min(m.ocorrido_em) from movimentacoes m
                   where m.loja_id = ${lojaId} and m.variacao_id = e.variacao_id) as chegada
            from estoques e
            join variacoes va on va.id = e.variacao_id
            join produtos p on p.id = va.produto_id
           where e.loja_id = ${lojaId} and e.quantidade > 0 ${this.naLista(sql.raw('e.variacao_id'), skus)}
        ) b
       where coalesce(b.ultima_venda, b.chegada) <= now() - make_interval(days => ${filtro.dias}::int)
    )`;
    const valores = sql.raw(`count(*)::int as skus, coalesce(sum(pa.saldo), 0)::bigint as unidades,
      coalesce(sum(pa.valor_custo), 0)::bigint as valor_custo,
      coalesce(sum(pa.valor_venda), 0)::bigint as valor_venda`);
    const doAparelho = filtro.aparelho ? this.condicaoAparelho(filtro.aparelho) : sql`true`;
    const [grupos, totais, itens, contagem] = await Promise.all([
      this.linhas(sql`
        with ${parados},
        alvos as (
          select pa.variacao_id,
                 case when cp.modelo_aparelho_id is not null then 'MODELO'
                      when cp.conector_id is not null then 'CONECTOR' else 'NENHUM' end as tipo,
                 coalesce(cp.modelo_aparelho_id, cp.conector_id) as id
            from parados pa left join compatibilidades cp on cp.variacao_id = pa.variacao_id
        )
        select a.tipo, a.id, mo.nome as modelo, ma.nome as marca, cn.nome as conector, ${valores},
               max(pa.dias_parado)::int as maior_dias
          from alvos a
          join parados pa on pa.variacao_id = a.variacao_id
          left join modelos_aparelho mo on a.tipo = 'MODELO' and mo.id = a.id
          left join marcas_aparelho ma on ma.id = mo.marca_aparelho_id
          left join conectores cn on a.tipo = 'CONECTOR' and cn.id = a.id
         group by a.tipo, a.id, mo.nome, ma.nome, cn.nome
         order by valor_custo desc, unidades desc, ma.nome nulls last, mo.nome, cn.nome`),
      this.linhas(sql`with ${parados} select ${valores} from parados pa`),
      this.linhas(sql`
        with ${parados}
        select pa.* from parados pa
         where ${doAparelho}
         order by pa.valor_custo desc, pa.dias_parado desc, pa.variacao_id
         limit ${filtro.porPagina} offset ${(filtro.pagina - 1) * filtro.porPagina}`),
      this.linhas(
        sql`with ${parados} select count(*)::int as total from parados pa where ${doAparelho}`,
      ),
    ]);
    const refs = await refsVariacoes(
      this.banco,
      ctx.empresaId,
      itens.map((l) => String(l.variacao_id)),
    );
    const t = totais[0]!;
    return {
      dias: filtro.dias,
      totais: {
        skus: num(t.skus),
        unidades: num(t.unidades),
        valorCusto: num(t.valor_custo),
        valorVenda: num(t.valor_venda),
      },
      grupos: grupos.map((l): GrupoParadoDto => ({
        aparelho: aparelhoDoGrupo(l),
        skus: num(l.skus),
        unidades: num(l.unidades),
        valorCusto: num(l.valor_custo),
        valorVenda: num(l.valor_venda),
        maiorDiasParado: num(l.maior_dias),
      })),
      itens: itens.map((l) => ({
        variacao: refs.get(String(l.variacao_id))!,
        ativo: Boolean(l.ativo),
        saldo: num(l.saldo),
        valorCusto: num(l.valor_custo),
        valorVenda: num(l.valor_venda),
        ultimaVenda: l.ultima_venda
          ? new Date(l.ultima_venda as string | Date).toISOString()
          : null,
        diasParado: num(l.dias_parado),
      })),
      total: num(contagem[0]!.total),
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  /** Itens parados de um grupo: um modelo, um conector ou os sem aparelho. */
  private condicaoAparelho(chave: string): SQL {
    if (chave === 'NENHUM') {
      return sql`not exists (select 1 from compatibilidades cp where cp.variacao_id = pa.variacao_id)`;
    }
    const [tipo, id] = chave.split(':') as [TipoAparelhoRelatorio, string];
    const coluna = sql.raw(tipo === 'MODELO' ? 'cp.modelo_aparelho_id' : 'cp.conector_id');
    return sql`exists (select 1 from compatibilidades cp
      where cp.variacao_id = pa.variacao_id and ${coluna} = ${id})`;
  }

  /* ── Movimento do estoque ────────────────────────────────────────────── */

  async movimento(ctx: Contexto, filtro: FiltroRelatorio): Promise<MovimentoEstoqueDto> {
    const lojaId = exigirLoja(ctx);
    const periodo = await this.intervalo(ctx, filtro);
    const skus = this.skusDoFiltro(ctx, filtro);
    const naLista = (coluna: string) => this.naLista(sql.raw(coluna), skus);
    const [saldos, linhas, compras] = await Promise.all([
      this.linhas(sql`
        select coalesce(sum(m.quantidade) filter (where m.ocorrido_em < ${periodo.inicio}), 0)::bigint
                 as inicial,
               coalesce(sum(m.quantidade) filter (where m.ocorrido_em < ${periodo.fim}), 0)::bigint
                 as final
          from movimentacoes m
         where m.loja_id = ${lojaId} and m.ocorrido_em < ${periodo.fim} ${naLista('m.variacao_id')}`),
      this.linhas(sql`
        select case
                 when m.tipo = 'ESTORNO' then m.origem_tipo || '_CANCELADA'
                 when m.tipo = 'AJUSTE' and inv.origem = 'IMPORTACAO' then 'IMPORTACAO'
                 when m.tipo = 'AJUSTE' and m.quantidade > 0 then 'INVENTARIO_SOBRA'
                 when m.tipo = 'AJUSTE' then 'INVENTARIO_FALTA'
                 else m.tipo
               end as tipo,
               case when m.tipo = 'SAIDA' then s.motivo end as motivo,
               sum(m.quantidade)::bigint as unidades,
               sum(round(m.quantidade * m.custo_unitario))::bigint as custo
          from movimentacoes m
          left join saidas s on m.origem_tipo = 'SAIDA' and s.id = m.origem_id
          left join inventarios inv on m.origem_tipo = 'INVENTARIO' and inv.id = m.origem_id
         where m.loja_id = ${lojaId}
           and m.ocorrido_em >= ${periodo.inicio} and m.ocorrido_em < ${periodo.fim}
           ${naLista('m.variacao_id')}
         group by 1, 2`),
      this.linhas(sql`
        select e.fornecedor_id, coalesce(f.nome_fantasia, f.razao_social) as nome,
               count(distinct e.id)::int as entradas, sum(ei.quantidade)::bigint as unidades,
               sum(ei.quantidade::bigint * ei.custo_unitario)::bigint as valor
          from entradas e
          join entradas_itens ei on ei.entrada_id = e.id
          left join fornecedores f on f.id = e.fornecedor_id
         where e.loja_id = ${lojaId} and e.status = 'CONFIRMADA'
           and e.criado_em >= ${periodo.inicio} and e.criado_em < ${periodo.fim}
           ${naLista('ei.variacao_id')}
         group by e.fornecedor_id, f.nome_fantasia, f.razao_social
         order by e.fornecedor_id is null, valor desc, nome`),
    ]);
    return {
      periodo: { de: filtro.de, ate: filtro.ate },
      saldoInicial: num(saldos[0]!.inicial),
      saldoFinal: num(saldos[0]!.final),
      linhas: linhas
        .map((l): LinhaMovimentoDto => ({
          tipo: String(l.tipo) as TipoLinhaMovimento,
          motivo: (l.motivo as MotivoSaida | null) ?? null,
          unidades: num(l.unidades),
          custo: num(l.custo),
        }))
        .sort(compararLinhasMovimento),
      comprasPorFornecedor: compras.map((l): ComprasFornecedorDto => ({
        fornecedor: l.fornecedor_id ? { id: String(l.fornecedor_id), nome: String(l.nome) } : null,
        entradas: num(l.entradas),
        unidades: num(l.unidades),
        valor: num(l.valor),
      })),
    };
  }

  /* ── Apoio ───────────────────────────────────────────────────────────── */

  private async linhas(consulta: SQL): Promise<Linha[]> {
    return (await this.banco.execute(consulta)).rows as Linha[];
  }

  private async intervalo(ctx: Contexto, p: Periodo): Promise<Intervalo> {
    const { fusoHorario } = await this.empresa.configuracoes(this.banco, ctx.empresaId);
    return {
      fuso: fusoHorario,
      inicio: sql`(${p.de}::date::timestamp at time zone ${fusoHorario})`,
      fim: sql`((${p.ate}::date + 1)::timestamp at time zone ${fusoHorario})`,
    };
  }

  /**
   * Subconsulta com os SKUs da empresa que passam nos filtros de item (os mesmos do catálogo);
   * `null` quando não há filtro de item.
   */
  private skusDoFiltro(ctx: Contexto, f: FiltroItensRelatorio): SQL | null {
    if (!f.categoriaId && !f.tipoId && !f.marcaId && !f.marcaAparelhoId && !f.modeloAparelhoId) {
      return null;
    }
    const consulta = this.banco
      .select({ id: variacoes.id })
      .from(variacoes)
      .innerJoin(produtos, eq(produtos.id, variacoes.produtoId))
      .where(
        and(
          ...condicoesCatalogo(ctx.empresaId, {
            pagina: 1,
            porPagina: 1,
            categoriaId: f.categoriaId,
            tipoId: f.tipoId,
            marcaId: f.marcaId,
            marcaAparelhoId: f.marcaAparelhoId,
            modeloAparelhoId: f.modeloAparelhoId,
          }),
        ),
      );
    return sql`(${consulta})`;
  }

  private naLista(coluna: SQL, skus: SQL | null): SQL {
    return skus ? sql`and ${coluna} in ${skus}` : sql``;
  }

  /**
   * Itens de vendas da loja no período (finalizadas, ou canceladas para o resumo). Com as
   * finalizadas vêm as devoluções do período como itens negativos (`devolucao`), sem venda,
   * na data em que foram feitas (regra D7); `perda` são as unidades devolvidas com defeito.
   */
  private itensVendidos(
    lojaId: string,
    periodo: Intervalo,
    skus: SQL | null,
    status: 'FINALIZADA' | 'CANCELADA' = 'FINALIZADA',
  ): SQL {
    const vendidos = sql`
      select vi.venda_id, vi.variacao_id, vi.quantidade, vi.preco_unitario, vi.desconto_item,
             vi.desconto_rateado, vi.total, round(vi.quantidade * vi.custo_unitario) as custo,
             vi.custo_unitario, v.criado_em, false as devolucao, 0 as perda
        from vendas_itens vi join vendas v on v.id = vi.venda_id
       where v.loja_id = ${lojaId} and v.status = ${status}
         and v.criado_em >= ${periodo.inicio} and v.criado_em < ${periodo.fim}
         ${this.naLista(sql.raw('vi.variacao_id'), skus)}`;
    if (status === 'CANCELADA') return vendidos;
    return sql`${vendidos}
      union all
      select null::uuid, di.variacao_id, -di.quantidade, 0, 0, 0, -di.valor,
             -round(di.quantidade * di.custo_unitario), di.custo_unitario, d.criado_em, true,
             case when di.destino = 'DEFEITO' then di.quantidade else 0 end
        from devolucoes_itens di join devolucoes d on d.id = di.devolucao_id
       where d.loja_id = ${lojaId} and d.status = 'CONFIRMADA'
         and d.criado_em >= ${periodo.inicio} and d.criado_em < ${periodo.fim}
         ${this.naLista(sql.raw('di.variacao_id'), skus)}`;
  }
}

function aparelhoDoGrupo(l: Linha): AparelhoRelatorioDto {
  const tipo = String(l.tipo) as TipoAparelhoRelatorio;
  if (tipo === 'MODELO') {
    return {
      chave: `MODELO:${String(l.id)}`,
      tipo,
      nome: String(l.modelo),
      marca: (l.marca as string | null) ?? null,
    };
  }
  if (tipo === 'CONECTOR') {
    return {
      chave: `CONECTOR:${String(l.id)}`,
      tipo,
      nome: `${String(l.conector)} (conector)`,
      marca: null,
    };
  }
  return { chave: 'NENHUM', tipo, nome: 'Sem aparelho (universal)', marca: null };
}
