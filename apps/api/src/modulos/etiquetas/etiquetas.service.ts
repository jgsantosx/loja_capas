import { Inject, Injectable } from '@nestjs/common';
import {
  type AtualizarModeloEtiqueta,
  type CodigosInternosDto,
  type CriarModeloEtiqueta,
  type DadosEtiquetaDto,
  ean13Valido,
  type FiltroPendentes,
  type ImpressaoEtiquetasDto,
  type ImprimirEtiquetas,
  type ListaPendentesDto,
  type ModeloEtiquetaDto,
  type SituacaoPendente,
} from '@loja/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { diferencas } from '../../comum/auditoria-diff.js';
import type { Contexto } from '../../comum/contexto.js';
import { ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import {
  codigosBarras,
  cores,
  impressoesEtiquetas,
  impressoesEtiquetasItens,
  modelosEtiqueta,
  produtos,
  variacoes,
} from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { exigirLoja, resumoAparelhos } from '../estoque/comum.js';
import { proximosCodigosInternos } from '../produtos/variacoes.service.js';

type LinhaModelo = typeof modelosEtiqueta.$inferSelect;

const paraModeloDto = (l: LinhaModelo): ModeloEtiquetaDto => ({
  id: l.id,
  nome: l.nome,
  formato: l.formato,
  larguraMm: l.larguraMm,
  alturaMm: l.alturaMm,
  colunas: l.colunas,
  linhas: l.linhas,
  espacoHorizontalMm: l.espacoHorizontalMm,
  espacoVerticalMm: l.espacoVerticalMm,
  margemSuperiorMm: l.margemSuperiorMm,
  margemEsquerdaMm: l.margemEsquerdaMm,
  dpi: l.dpi as ModeloEtiquetaDto['dpi'],
  conteudo: l.conteudo,
  padrao: l.padrao,
  ativo: l.ativo,
});

/** Aparelhos compatíveis da variação, como em `refsVariacoes`. */
const APARELHOS = sql<string[]>`coalesce((
  select array_agg(coalesce(mo.nome, cn.nome || ' (conector)') order by mo.nome nulls last, cn.nome)
  from compatibilidades cp
  left join modelos_aparelho mo on mo.id = cp.modelo_aparelho_id
  left join conectores cn on cn.id = cp.conector_id
  where cp.variacao_id = ${variacoes.id}), '{}')`;

/** Códigos internos da variação, do mais antigo para o mais novo. */
const INTERNOS = sql<string[]>`coalesce((
  select array_agg(cb.codigo order by cb.criado_em, cb.codigo)
  from codigos_barras cb
  where cb.variacao_id = ${variacoes.id} and cb.tipo = 'INTERNO'), '{}')`;

/** Códigos de fabricante com 13 dígitos que nenhuma outra variação usa. */
const FABRICANTE_EXCLUSIVOS = sql<string[]>`coalesce((
  select array_agg(cb.codigo order by cb.criado_em, cb.codigo)
  from codigos_barras cb
  where cb.variacao_id = ${variacoes.id} and cb.tipo = 'FABRICANTE' and cb.codigo ~ '^[0-9]{13}$'
    and not exists (
      select 1 from codigos_barras o
      where o.empresa_id = cb.empresa_id and o.codigo = cb.codigo and o.variacao_id <> cb.variacao_id
    )), '{}')`;

/**
 * Código das barras da etiqueta (regra ET1): o interno do SKU; sem ele, um EAN-13 de fabricante
 * válido que só esse SKU usa (o mesmo código em várias cores obrigaria o caixa a perguntar qual).
 */
function codigoDaEtiqueta(internos: string[], fabricante: string[]): string | null {
  return internos.find(ean13Valido) ?? fabricante.find(ean13Valido) ?? null;
}

/** Etiquetas: modelos, dados para imprimir, registro das impressões e o que está pendente. */
@Injectable()
export class EtiquetasService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly auditoria: AuditoriaService,
  ) {}

  /* ── Modelos ─────────────────────────────────────────────────────────── */

  async listarModelos(ctx: Contexto): Promise<ModeloEtiquetaDto[]> {
    const linhas = await this.banco
      .select()
      .from(modelosEtiqueta)
      .where(eq(modelosEtiqueta.empresaId, ctx.empresaId))
      .orderBy(desc(modelosEtiqueta.padrao), asc(modelosEtiqueta.nomeChave));
    return linhas.map(paraModeloDto);
  }

  async criarModelo(ctx: Contexto, dados: CriarModeloEtiqueta): Promise<ModeloEtiquetaDto> {
    return this.banco.transaction(async (tx) => {
      // O primeiro modelo da empresa vira o padrão.
      const [existente] = await tx
        .select({ id: modelosEtiqueta.id })
        .from(modelosEtiqueta)
        .where(eq(modelosEtiqueta.empresaId, ctx.empresaId))
        .limit(1);
      const padrao = dados.padrao || !existente;
      if (padrao) await this.tirarPadrao(tx, ctx.empresaId);
      const [linha] = await tx
        .insert(modelosEtiqueta)
        .values({ ...dados, empresaId: ctx.empresaId, padrao })
        .returning();
      const dto = paraModeloDto(linha!);
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'modelo_etiqueta',
        entidadeId: dto.id,
        acao: 'CRIAR',
        depois: { ...dto },
      });
      return dto;
    });
  }

  async atualizarModelo(
    ctx: Contexto,
    id: string,
    dados: AtualizarModeloEtiqueta,
  ): Promise<ModeloEtiquetaDto> {
    return this.banco.transaction(async (tx) => {
      const [atual] = await tx
        .select()
        .from(modelosEtiqueta)
        .where(and(eq(modelosEtiqueta.id, id), eq(modelosEtiqueta.empresaId, ctx.empresaId)))
        .for('update');
      if (!atual) throw new ErroNaoEncontrado('Modelo de etiqueta');
      if (dados.padrao && !dados.ativo) {
        throw new ErroRegraNegocio('MODELO_PADRAO_INATIVO', 'O modelo padrão precisa estar ativo.');
      }
      if (dados.padrao && !atual.padrao) await this.tirarPadrao(tx, ctx.empresaId);
      const [novo] = await tx
        .update(modelosEtiqueta)
        .set(dados)
        .where(eq(modelosEtiqueta.id, id))
        .returning();
      const diff = diferencas({ ...paraModeloDto(atual) }, { ...paraModeloDto(novo!) });
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'modelo_etiqueta',
          entidadeId: id,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return paraModeloDto(novo!);
    });
  }

  private async tirarPadrao(tx: Executor, empresaId: string): Promise<void> {
    await tx
      .update(modelosEtiqueta)
      .set({ padrao: false })
      .where(and(eq(modelosEtiqueta.empresaId, empresaId), eq(modelosEtiqueta.padrao, true)));
  }

  /* ── Dados das etiquetas ─────────────────────────────────────────────── */

  /** O que vai impresso em cada etiqueta, lido agora (regras ET1 e ET2). */
  async dados(ctx: Contexto, variacaoIds: string[]): Promise<DadosEtiquetaDto[]> {
    const mapa = await this.dadosPorId(this.banco, ctx.empresaId, variacaoIds);
    if (variacaoIds.some((id) => !mapa.has(id))) throw new ErroNaoEncontrado('Item');
    return variacaoIds.map((id) => mapa.get(id)!);
  }

  private async dadosPorId(
    executor: Executor,
    empresaId: string,
    ids: string[],
  ): Promise<Map<string, DadosEtiquetaDto>> {
    if (ids.length === 0) return new Map();
    const linhas = await executor
      .select({
        id: variacoes.id,
        sku: variacoes.sku,
        produtoId: produtos.id,
        nome: produtos.nome,
        cor: cores.nome,
        complemento: variacoes.complemento,
        preco: sql<number>`coalesce(${variacoes.precoVenda}, ${produtos.precoVenda})`,
        ativo: sql<boolean>`${variacoes.ativo} and ${produtos.ativo}`,
        aparelhos: APARELHOS,
        internos: INTERNOS,
        fabricante: FABRICANTE_EXCLUSIVOS,
      })
      .from(variacoes)
      .innerJoin(produtos, eq(produtos.id, variacoes.produtoId))
      .leftJoin(cores, eq(cores.id, variacoes.corId))
      .where(and(eq(variacoes.empresaId, empresaId), inArray(variacoes.id, [...new Set(ids)])));
    return new Map(
      linhas.map((l) => [
        l.id,
        {
          variacaoId: l.id,
          produtoId: l.produtoId,
          sku: l.sku,
          nome: l.nome,
          detalhe: [l.cor, l.complemento, resumoAparelhos(l.aparelhos)].filter(Boolean).join(' · '),
          preco: Number(l.preco),
          codigoBarras: codigoDaEtiqueta(l.internos, l.fabricante),
          ativo: l.ativo,
        },
      ]),
    );
  }

  /* ── Impressão ───────────────────────────────────────────────────────── */

  /**
   * Registra a impressão na loja ativa (regra ET3) e devolve o que imprimir, com preço e código
   * lidos agora. A interface só manda para a impressora o que voltou daqui.
   */
  async imprimir(ctx: Contexto, dados: ImprimirEtiquetas): Promise<ImpressaoEtiquetasDto> {
    const lojaId = exigirLoja(ctx);
    return this.banco.transaction(async (tx) => {
      const [modelo] = await tx
        .select({ id: modelosEtiqueta.id, ativo: modelosEtiqueta.ativo })
        .from(modelosEtiqueta)
        .where(
          and(eq(modelosEtiqueta.id, dados.modeloId), eq(modelosEtiqueta.empresaId, ctx.empresaId)),
        );
      if (!modelo) throw new ErroNaoEncontrado('Modelo de etiqueta');
      if (!modelo.ativo) {
        throw new ErroRegraNegocio('MODELO_INATIVO', 'Este modelo de etiqueta está desativado.');
      }
      const ids = dados.itens.map((i) => i.variacaoId);
      const mapa = await this.dadosPorId(tx, ctx.empresaId, ids);
      if (ids.some((id) => !mapa.has(id))) throw new ErroNaoEncontrado('Item');
      const inativo = ids.map((id) => mapa.get(id)!).find((d) => !d.ativo);
      if (inativo) {
        throw new ErroRegraNegocio(
          'ITEM_INATIVO',
          `O item ${inativo.sku} está desativado: ative-o antes de imprimir a etiqueta.`,
        );
      }
      const totalEtiquetas = dados.itens.reduce((a, i) => a + i.quantidade, 0);
      const [impressao] = await tx
        .insert(impressoesEtiquetas)
        .values({
          empresaId: ctx.empresaId,
          lojaId,
          modeloId: modelo.id,
          totalEtiquetas,
          criadoPor: ctx.usuarioId,
        })
        .returning();
      const itens = dados.itens.map((i) => ({
        ...mapa.get(i.variacaoId)!,
        quantidade: i.quantidade,
      }));
      await tx.insert(impressoesEtiquetasItens).values(
        itens.map((i) => ({
          impressaoId: impressao!.id,
          variacaoId: i.variacaoId,
          quantidade: i.quantidade,
          preco: i.preco,
          codigoBarras: i.codigoBarras,
          criadoEm: impressao!.criadoEm,
        })),
      );
      return {
        id: impressao!.id,
        criadoEm: impressao!.criadoEm.toISOString(),
        totalEtiquetas,
        itens,
      };
    });
  }

  /* ── Pendentes ───────────────────────────────────────────────────────── */

  /**
   * Itens com saldo na loja ativa que pedem etiqueta (regra ET3): o preço mudou desde a última
   * etiqueta impressa na loja, ou nunca tiveram etiqueta impressa na loja.
   */
  async pendentes(ctx: Contexto, filtro: FiltroPendentes): Promise<ListaPendentesDto> {
    const lojaId = exigirLoja(ctx);
    const categoria = filtro.categoriaId ? sql`and p.categoria_id = ${filtro.categoriaId}` : sql``;
    const base = sql`
      with ultima as (
        select distinct on (ii.variacao_id) ii.variacao_id, ii.preco, i.criado_em
        from impressoes_etiquetas_itens ii
        join impressoes_etiquetas i on i.id = ii.impressao_id
        where i.loja_id = ${lojaId}
        order by ii.variacao_id, i.criado_em desc, i.id desc
      )
      select v.id, p.nome, v.sku, e.quantidade as saldo, u.preco as preco_impresso,
        u.criado_em as impresso_em,
        case when u.variacao_id is null then 'SEM_ETIQUETA'
             when u.preco <> coalesce(v.preco_venda, p.preco_venda) then 'PRECO_ALTERADO'
        end as situacao
      from estoques e
      join variacoes v on v.id = e.variacao_id
      join produtos p on p.id = v.produto_id
      left join ultima u on u.variacao_id = v.id
      where e.loja_id = ${lojaId} and e.quantidade > 0 and v.ativo and p.ativo ${categoria}`;

    const resumo = await this.banco.execute<{ situacao: SituacaoPendente; n: number }>(sql`
      select situacao, count(*)::int as n from (${base}) x
      where situacao is not null group by situacao`);
    const pagina = await this.banco.execute<{
      id: string;
      saldo: number;
      preco_impresso: number | null;
      impresso_em: Date | string | null;
      total: number;
    }>(sql`
      select id, saldo, preco_impresso, impresso_em, count(*) over ()::int as total
      from (${base}) x
      where situacao = ${filtro.situacao}
      order by lower(nome), sku
      limit ${filtro.porPagina} offset ${(filtro.pagina - 1) * filtro.porPagina}`);

    const dados = await this.dadosPorId(
      this.banco,
      ctx.empresaId,
      pagina.rows.map((l) => l.id),
    );
    const contagem = Object.fromEntries(resumo.rows.map((l) => [l.situacao, l.n]));
    return {
      itens: pagina.rows.map((l) => ({
        ...dados.get(l.id)!,
        saldo: l.saldo,
        ultimaImpressao:
          l.preco_impresso === null || l.impresso_em === null
            ? null
            : { preco: l.preco_impresso, em: new Date(l.impresso_em).toISOString() },
      })),
      total: pagina.rows[0]?.total ?? 0,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
      resumo: {
        PRECO_ALTERADO: contagem.PRECO_ALTERADO ?? 0,
        SEM_ETIQUETA: contagem.SEM_ETIQUETA ?? 0,
      },
    };
  }

  /* ── Códigos internos ────────────────────────────────────────────────── */

  /**
   * Dá código interno (EAN-13 "20…") aos itens da lista que não têm código próprio para a
   * etiqueta (regra ET1). Quem já tem fica como está.
   */
  async gerarCodigosInternos(ctx: Contexto, variacaoIds: string[]): Promise<CodigosInternosDto> {
    return this.banco.transaction(async (tx) => {
      // Trava as variações em ordem fixa: duas chamadas ao mesmo tempo não geram dois códigos.
      const travadas = await tx
        .select({ id: variacoes.id, produtoId: variacoes.produtoId })
        .from(variacoes)
        .where(and(eq(variacoes.empresaId, ctx.empresaId), inArray(variacoes.id, variacaoIds)))
        .orderBy(asc(variacoes.id))
        .for('update');
      if (travadas.length !== new Set(variacaoIds).size) throw new ErroNaoEncontrado('Item');
      const antes = await this.dadosPorId(tx, ctx.empresaId, variacaoIds);
      const sem = travadas.filter((v) => antes.get(v.id)!.codigoBarras === null);
      if (sem.length > 0) {
        const codigos = await proximosCodigosInternos(tx, sem.length);
        await tx.insert(codigosBarras).values(
          sem.map((v, i) => ({
            empresaId: ctx.empresaId,
            produtoId: v.produtoId,
            variacaoId: v.id,
            codigo: codigos[i]!,
            tipo: 'INTERNO' as const,
          })),
        );
        for (const [i, v] of sem.entries()) {
          await this.auditoria.registrar(tx, ctx, {
            entidade: 'variacao',
            entidadeId: v.id,
            acao: 'ATUALIZAR',
            depois: { codigoInterno: codigos[i] },
          });
        }
      }
      const depois = await this.dadosPorId(tx, ctx.empresaId, variacaoIds);
      return { gerados: sem.length, itens: variacaoIds.map((id) => depois.get(id)!) };
    });
  }
}
