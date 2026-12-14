import { Inject, Injectable } from '@nestjs/common';
import {
  type AtualizarVariacao,
  type CompatibilidadeEntrada,
  codigoInterno,
  type FiltroCatalogo,
  type ItemCatalogoDto,
  normalizarChave,
  type Pagina,
  siglaProduto,
  type TipoCodigoBarras,
  skuLivre,
  sugerirSku,
  type VariacaoEntrada,
} from '@loja/shared';
import { and, asc, count, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { diferencas } from '../../comum/auditoria-diff.js';
import { escaparLike } from '../../comum/busca.js';
import type { Contexto } from '../../comum/contexto.js';
import { ErroConflito, ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import {
  categorias,
  codigosBarras,
  compatibilidades,
  conectores,
  cores,
  estoques,
  marcas,
  marcasAparelho,
  materiais,
  modelosAparelho,
  produtos,
  variacoes,
} from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import {
  cat,
  comoCodigo,
  condicoesCatalogo,
  consultaItens,
  juncaoEstoque,
  opcoesEstoque,
  paraItemCatalogo,
  tp,
  VARIACAO_ID,
} from './consultas.js';

/** O que as regras da variação precisam saber do produto. */
export interface ProdutoBase {
  id: string;
  nome: string;
  categoriaNome: string;
  exigeCompatibilidade: boolean;
  usaCor: boolean;
}

/** Estado completo de uma variação, já normalizado, pronto para validar e gravar. */
interface EstadoVariacao {
  sku: string | null;
  corId: string | null;
  complemento: string | null;
  precoVenda: number | null;
  compatibilidades: CompatibilidadeEntrada[];
  codigosBarras: string[];
  ativo: boolean;
}

interface Referencias {
  cores: Map<string, { nome: string; ativo: boolean }>;
  modelos: Map<string, { nome: string; marca: string; ativo: boolean }>;
  conectores: Map<string, { nome: string }>;
}

export const alvoDe = (c: CompatibilidadeEntrada) =>
  'modeloAparelhoId' in c ? `m:${c.modeloAparelhoId}` : `c:${c.conectorId}`;

function unicos<T>(itens: T[], chave: (t: T) => string): T[] {
  const vistos = new Set<string>();
  return itens.filter((i) => {
    const k = chave(i);
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

/** Duas variações ativas do mesmo produto não podem ter a mesma cor + complemento + aparelhos. */
export function chaveCombinacao(
  e: { corId: string | null; complemento: string | null },
  alvos: string[],
) {
  return [e.corId ?? '-', normalizarChave(e.complemento ?? ''), [...alvos].sort().join(',')].join(
    '|',
  );
}

@Injectable()
export class VariacoesService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly auditoria: AuditoriaService,
  ) {}

  /* ── Consulta ────────────────────────────────────────────────────────── */

  /**
   * Busca de catálogo: uma linha por SKU, com produto, cor, aparelhos compatíveis e preço.
   * Com texto, resultados com SKU/código exato vêm primeiro.
   */
  async buscar(ctx: Contexto, filtro: FiltroCatalogo): Promise<Pagina<ItemCatalogoDto>> {
    const onde = and(...condicoesCatalogo(ctx.empresaId, filtro));
    const codigo = filtro.busca ? comoCodigo(filtro.busca) : null;
    const ordem = [
      ...(codigo
        ? [
            desc(sql`(${variacoes.sku} = ${codigo} or exists (select 1 from codigos_barras cb
              where cb.variacao_id = ${VARIACAO_ID} and cb.codigo = ${codigo}))`),
          ]
        : []),
      asc(produtos.nomeChave),
      asc(variacoes.sku),
    ];
    const [linhas, [contagem]] = await Promise.all([
      consultaItens(this.banco, ctx.lojaId)
        .where(onde)
        .orderBy(...ordem)
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco
        .select({ total: count() })
        .from(variacoes)
        .innerJoin(produtos, eq(produtos.id, variacoes.produtoId))
        .innerJoin(cat, eq(cat.id, produtos.categoriaId))
        .leftJoin(tp, eq(tp.id, produtos.tipoId))
        .leftJoin(marcas, eq(marcas.id, produtos.marcaId))
        .leftJoin(materiais, eq(materiais.id, produtos.materialId))
        .leftJoin(cores, eq(cores.id, variacoes.corId))
        .leftJoin(estoques, juncaoEstoque(ctx.lojaId))
        .where(onde),
    ]);
    const opcoes = opcoesEstoque(ctx);
    return {
      itens: linhas.map((l) => paraItemCatalogo(l, opcoes)),
      total: contagem!.total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  async obter(
    ctx: Contexto,
    id: string,
    executor: Executor = this.banco,
  ): Promise<ItemCatalogoDto> {
    const [linha] = await consultaItens(executor, ctx.lojaId).where(
      and(eq(variacoes.id, id), eq(variacoes.empresaId, ctx.empresaId)),
    );
    if (!linha) throw new ErroNaoEncontrado('Variação');
    return paraItemCatalogo(linha, opcoesEstoque(ctx));
  }

  /* ── Gravação ────────────────────────────────────────────────────────── */

  /**
   * Cria variações de um produto (dentro da transação de quem chama, com o produto travado).
   * Valida as regras da categoria, combinações repetidas, SKUs e códigos de barras.
   * Devolve os ids criados, na ordem de `entradas`.
   */
  async inserir(
    tx: Executor,
    ctx: Contexto,
    produto: ProdutoBase,
    entradas: VariacaoEntrada[],
  ): Promise<string[]> {
    if (entradas.length === 0) return [];
    const estados: EstadoVariacao[] = entradas.map((e) => ({
      sku: e.sku ?? null,
      corId: e.corId,
      complemento: e.complemento,
      precoVenda: e.precoVenda,
      compatibilidades: unicos(e.compatibilidades, alvoDe),
      codigosBarras: unicos(e.codigosBarras, (c) => c),
      ativo: true,
    }));
    const refs = await this.carregarReferencias(tx, ctx.empresaId, estados);
    const rotulo = (i: number) => estados[i]!.sku ?? `nº ${i + 1}`;
    estados.forEach((e, i) => this.validarRegras(produto, e, refs, `Variação ${rotulo(i)}`));

    // Combinações repetidas: contra as variações ativas e dentro do próprio lote.
    const combinacoes = await this.combinacoesAtivas(tx, produto.id);
    estados.forEach((e, i) => {
      const chave = chaveCombinacao(e, e.compatibilidades.map(alvoDe));
      const existente = combinacoes.get(chave);
      if (existente) {
        throw new ErroConflito(
          `Variação ${rotulo(i)}: já existe uma variação com a mesma cor e aparelhos neste produto (SKU ${existente}).`,
          'VARIACAO_REPETIDA',
        );
      }
      combinacoes.set(chave, e.sku ?? `nº ${i + 1}`);
    });

    const skus = await this.definirSkus(tx, ctx.empresaId, produto, estados, refs);
    // O mesmo código em duas variações deste produto é permitido (código da linha toda).
    await this.exigirCodigosLivres(
      tx,
      ctx.empresaId,
      produto.id,
      estados.flatMap((e) => e.codigosBarras),
    );

    const criadas = await tx
      .insert(variacoes)
      .values(
        estados.map((e, i) => ({
          empresaId: ctx.empresaId,
          produtoId: produto.id,
          sku: skus[i]!,
          corId: e.corId,
          complemento: e.complemento,
          precoVenda: e.precoVenda,
        })),
      )
      .returning({ id: variacoes.id, sku: variacoes.sku });
    const idPorSku = new Map(criadas.map((v) => [v.sku, v.id]));
    const ids = skus.map((s) => idPorSku.get(s)!);

    const internos = entradas.filter((e) => e.gerarCodigoInterno).length;
    const sequencias = internos > 0 ? await this.proximosCodigosInternos(tx, internos) : [];
    const linhasCompat = estados.flatMap((e, i) =>
      e.compatibilidades.map((c) => ({ variacaoId: ids[i]!, ...c })),
    );
    const linhasCodigos = estados.flatMap((e, i) => {
      const base = { empresaId: ctx.empresaId, produtoId: produto.id, variacaoId: ids[i]! };
      const codigos: (typeof base & { codigo: string; tipo: TipoCodigoBarras })[] =
        e.codigosBarras.map((codigo) => ({ ...base, codigo, tipo: 'FABRICANTE' }));
      if (entradas[i]!.gerarCodigoInterno) {
        codigos.push({ ...base, codigo: sequencias.shift()!, tipo: 'INTERNO' as const });
      }
      return codigos;
    });
    if (linhasCompat.length > 0) await tx.insert(compatibilidades).values(linhasCompat);
    if (linhasCodigos.length > 0) await tx.insert(codigosBarras).values(linhasCodigos);

    for (const [i, e] of estados.entries()) {
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'variacao',
        entidadeId: ids[i]!,
        acao: 'CRIAR',
        depois: {
          produto: produto.nome,
          ...this.camposAuditaveis({ ...e, sku: skus[i]! }, refs),
          codigosBarras: linhasCodigos.filter((c) => c.variacaoId === ids[i]).map((c) => c.codigo),
        },
      });
    }
    return ids;
  }

  async atualizar(ctx: Contexto, id: string, dados: AtualizarVariacao): Promise<ItemCatalogoDto> {
    return this.banco.transaction(async (tx) => {
      const [alvo] = await tx
        .select({ produtoId: variacoes.produtoId })
        .from(variacoes)
        .where(and(eq(variacoes.id, id), eq(variacoes.empresaId, ctx.empresaId)));
      if (!alvo) throw new ErroNaoEncontrado('Variação');
      const produto = await this.travarProduto(tx, ctx, alvo.produtoId);

      const atual = await this.estadoAtual(tx, id);
      const novo: EstadoVariacao = {
        sku: dados.sku ?? atual.sku,
        corId: dados.corId !== undefined ? dados.corId : atual.corId,
        complemento: dados.complemento !== undefined ? dados.complemento : atual.complemento,
        precoVenda: dados.precoVenda !== undefined ? dados.precoVenda : atual.precoVenda,
        compatibilidades: unicos(dados.compatibilidades ?? atual.compatibilidades, alvoDe),
        codigosBarras: unicos(dados.codigosBarras ?? atual.codigosBarras, (c) => c),
        ativo: dados.ativo ?? atual.ativo,
      };
      const refs = await this.carregarReferencias(tx, ctx.empresaId, [atual, novo]);

      if (novo.ativo) {
        this.validarRegras(produto, novo, refs, `Variação ${novo.sku}`, atual);
        const combinacoes = await this.combinacoesAtivas(tx, produto.id, id);
        const existente = combinacoes.get(chaveCombinacao(novo, novo.compatibilidades.map(alvoDe)));
        if (existente) {
          throw new ErroConflito(
            `Já existe uma variação com a mesma cor e aparelhos neste produto (SKU ${existente}).`,
            'VARIACAO_REPETIDA',
          );
        }
      }
      if (novo.sku !== atual.sku) await this.exigirSkuLivre(tx, ctx.empresaId, novo.sku!, id);

      if (dados.codigosBarras) {
        await this.exigirCodigosLivres(tx, ctx.empresaId, produto.id, novo.codigosBarras);
        const tipos = await tx
          .select({ codigo: codigosBarras.codigo, tipo: codigosBarras.tipo })
          .from(codigosBarras)
          .where(eq(codigosBarras.variacaoId, id));
        const tipoAtual = new Map(tipos.map((t) => [t.codigo, t.tipo]));
        await tx.delete(codigosBarras).where(eq(codigosBarras.variacaoId, id));
        if (novo.codigosBarras.length > 0) {
          await tx.insert(codigosBarras).values(
            novo.codigosBarras.map((codigo) => ({
              empresaId: ctx.empresaId,
              produtoId: produto.id,
              variacaoId: id,
              codigo,
              tipo: tipoAtual.get(codigo) ?? ('FABRICANTE' as const),
            })),
          );
        }
      }
      if (dados.compatibilidades) {
        await tx.delete(compatibilidades).where(eq(compatibilidades.variacaoId, id));
        if (novo.compatibilidades.length > 0) {
          await tx
            .insert(compatibilidades)
            .values(novo.compatibilidades.map((c) => ({ variacaoId: id, ...c })));
        }
      }
      await tx
        .update(variacoes)
        .set({
          sku: novo.sku!,
          corId: novo.corId,
          complemento: novo.complemento,
          precoVenda: novo.precoVenda,
          ativo: novo.ativo,
        })
        .where(eq(variacoes.id, id));

      const diff = diferencas(
        { ...this.camposAuditaveis(atual, refs), codigosBarras: atual.codigosBarras },
        { ...this.camposAuditaveis(novo, refs), codigosBarras: novo.codigosBarras },
      );
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'variacao',
          entidadeId: id,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return this.obter(ctx, id, tx);
    });
  }

  /** Acrescenta um código de barras interno (para etiqueta). Se já houver um, mantém. */
  async gerarCodigoInterno(ctx: Contexto, id: string): Promise<ItemCatalogoDto> {
    return this.banco.transaction(async (tx) => {
      const [alvo] = await tx
        .select({ produtoId: variacoes.produtoId })
        .from(variacoes)
        .where(and(eq(variacoes.id, id), eq(variacoes.empresaId, ctx.empresaId)))
        .for('update');
      if (!alvo) throw new ErroNaoEncontrado('Variação');
      const [existente] = await tx
        .select({ id: codigosBarras.id })
        .from(codigosBarras)
        .where(and(eq(codigosBarras.variacaoId, id), eq(codigosBarras.tipo, 'INTERNO')));
      if (!existente) {
        const [codigo] = await this.proximosCodigosInternos(tx, 1);
        await tx.insert(codigosBarras).values({
          empresaId: ctx.empresaId,
          produtoId: alvo.produtoId,
          variacaoId: id,
          codigo: codigo!,
          tipo: 'INTERNO',
        });
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'variacao',
          entidadeId: id,
          acao: 'ATUALIZAR',
          depois: { codigoInterno: codigo },
        });
      }
      return this.obter(ctx, id, tx);
    });
  }

  /**
   * Ao trocar a categoria do produto, as variações ativas precisam seguir as regras da nova
   * categoria (cor e compatibilidade).
   */
  async exigirCompativeisComCategoria(tx: Executor, produto: ProdutoBase): Promise<void> {
    const [r] = await tx
      .select({
        semCor: sql<number>`count(*) filter (where ${variacoes.corId} is null)::int`,
        comCor: sql<number>`count(*) filter (where ${variacoes.corId} is not null)::int`,
        semCompatibilidade: sql<number>`count(*) filter (where not exists (
          select 1 from compatibilidades cp where cp.variacao_id = ${VARIACAO_ID}))::int`,
      })
      .from(variacoes)
      .where(and(eq(variacoes.produtoId, produto.id), eq(variacoes.ativo, true)));
    const problemas: string[] = [];
    if (produto.usaCor && r!.semCor > 0) problemas.push(`${r!.semCor} sem cor`);
    if (!produto.usaCor && r!.comCor > 0) problemas.push(`${r!.comCor} com cor`);
    if (produto.exigeCompatibilidade && r!.semCompatibilidade > 0) {
      problemas.push(`${r!.semCompatibilidade} sem aparelho compatível`);
    }
    if (problemas.length > 0) {
      throw new ErroRegraNegocio(
        'VARIACOES_FORA_DA_CATEGORIA',
        `As variações ativas não seguem as regras da categoria ${produto.categoriaNome} ` +
          `(${problemas.join(', ')}). Ajuste ou inative essas variações antes de trocar.`,
      );
    }
  }

  /** Trava o produto (serializa alterações de variações dele) e devolve as regras da categoria. */
  async travarProduto(tx: Executor, ctx: Contexto, produtoId: string): Promise<ProdutoBase> {
    const [p] = await tx
      .select({
        id: produtos.id,
        nome: produtos.nome,
        categoriaNome: categorias.nome,
        exigeCompatibilidade: categorias.exigeCompatibilidade,
        usaCor: categorias.usaCor,
      })
      .from(produtos)
      .innerJoin(categorias, eq(categorias.id, produtos.categoriaId))
      .where(and(eq(produtos.id, produtoId), eq(produtos.empresaId, ctx.empresaId)))
      .for('update', { of: produtos });
    if (!p) throw new ErroNaoEncontrado('Produto');
    return p;
  }

  /* ── Auxiliares ──────────────────────────────────────────────────────── */

  private async carregarReferencias(
    tx: Executor,
    empresaId: string,
    estados: Pick<EstadoVariacao, 'corId' | 'compatibilidades'>[],
  ): Promise<Referencias> {
    const corIds = [...new Set(estados.flatMap((e) => (e.corId ? [e.corId] : [])))];
    const compat = estados.flatMap((e) => e.compatibilidades);
    const modeloIds = [
      ...new Set(compat.flatMap((c) => ('modeloAparelhoId' in c ? [c.modeloAparelhoId] : []))),
    ];
    const conectorIds = [
      ...new Set(compat.flatMap((c) => ('conectorId' in c ? [c.conectorId] : []))),
    ];
    const [linhasCores, linhasModelos, linhasConectores] = await Promise.all([
      corIds.length
        ? tx
            .select({ id: cores.id, nome: cores.nome, ativo: cores.ativo })
            .from(cores)
            .where(and(eq(cores.empresaId, empresaId), inArray(cores.id, corIds)))
        : [],
      modeloIds.length
        ? tx
            .select({
              id: modelosAparelho.id,
              nome: modelosAparelho.nome,
              marca: marcasAparelho.nome,
              ativo: modelosAparelho.ativo,
            })
            .from(modelosAparelho)
            .innerJoin(marcasAparelho, eq(marcasAparelho.id, modelosAparelho.marcaAparelhoId))
            .where(
              and(
                inArray(modelosAparelho.id, modeloIds),
                or(isNull(modelosAparelho.empresaId), eq(modelosAparelho.empresaId, empresaId)),
              ),
            )
        : [],
      conectorIds.length
        ? tx
            .select({ id: conectores.id, nome: conectores.nome })
            .from(conectores)
            .where(inArray(conectores.id, conectorIds))
        : [],
    ]);
    return {
      cores: new Map(linhasCores.map((c) => [c.id, c])),
      modelos: new Map(linhasModelos.map((m) => [m.id, m])),
      conectores: new Map(linhasConectores.map((c) => [c.id, c])),
    };
  }

  /**
   * Regras da categoria e das referências. Itens inativos (cor, modelo) só são aceitos se já
   * estavam na variação (`anterior`), para não forçar a troca ao editar outro campo.
   */
  private validarRegras(
    produto: ProdutoBase,
    e: EstadoVariacao,
    refs: Referencias,
    rotulo: string,
    anterior?: EstadoVariacao,
  ): void {
    const falha = (codigo: string, mensagem: string) =>
      new ErroRegraNegocio(codigo, `${rotulo}: ${mensagem}`);
    if (produto.usaCor && !e.corId) {
      throw falha('COR_OBRIGATORIA', `a categoria ${produto.categoriaNome} exige a cor.`);
    }
    if (!produto.usaCor && e.corId) {
      throw falha('COR_NAO_SE_APLICA', `a categoria ${produto.categoriaNome} não usa cor.`);
    }
    if (e.corId) {
      const cor = refs.cores.get(e.corId);
      if (!cor) throw falha('COR_INVALIDA', 'cor inexistente.');
      if (!cor.ativo && anterior?.corId !== e.corId)
        throw falha('COR_INATIVA', `a cor ${cor.nome} está inativa.`);
    }
    if (produto.exigeCompatibilidade && e.compatibilidades.length === 0) {
      throw falha(
        'COMPATIBILIDADE_OBRIGATORIA',
        `a categoria ${produto.categoriaNome} exige ao menos um aparelho ou conector compatível.`,
      );
    }
    const jaLigados = new Set(anterior?.compatibilidades.map(alvoDe));
    for (const c of e.compatibilidades) {
      if ('modeloAparelhoId' in c) {
        const modelo = refs.modelos.get(c.modeloAparelhoId);
        if (!modelo) throw falha('MODELO_INVALIDO', 'modelo de aparelho inexistente.');
        if (!modelo.ativo && !jaLigados.has(alvoDe(c))) {
          throw falha('MODELO_INATIVO', `o modelo ${modelo.nome} está inativo.`);
        }
      } else if (!refs.conectores.has(c.conectorId)) {
        throw falha('CONECTOR_INVALIDO', 'conector inexistente.');
      }
    }
  }

  /** Chave de combinação → SKU, das variações ativas do produto (exceto `ignorarId`). */
  async combinacoesAtivas(
    tx: Executor,
    produtoId: string,
    ignorarId?: string,
  ): Promise<Map<string, string>> {
    const linhas = await tx
      .select({
        sku: variacoes.sku,
        corId: variacoes.corId,
        complemento: variacoes.complemento,
        alvos: sql<
          string[]
        >`coalesce((select array_agg(coalesce('m:' || cp.modelo_aparelho_id, 'c:' || cp.conector_id))
          from compatibilidades cp where cp.variacao_id = ${VARIACAO_ID}), '{}')`,
      })
      .from(variacoes)
      .where(
        and(
          eq(variacoes.produtoId, produtoId),
          eq(variacoes.ativo, true),
          ignorarId ? ne(variacoes.id, ignorarId) : undefined,
        ),
      );
    return new Map(linhas.map((l) => [chaveCombinacao(l, l.alvos), l.sku]));
  }

  /** SKUs informados são conferidos; os vazios recebem sugestão livre (com sufixo se preciso). */
  private async definirSkus(
    tx: Executor,
    empresaId: string,
    produto: ProdutoBase,
    estados: EstadoVariacao[],
    refs: Referencias,
  ): Promise<string[]> {
    const informados = estados.flatMap((e) => (e.sku ? [e.sku] : []));
    const repetido = informados.find((s, i) => informados.indexOf(s) !== i);
    if (repetido) throw new ErroConflito(`SKU ${repetido} repetido na lista.`, 'SKU_EM_USO');

    const prefixo = siglaProduto(produto.nome) || 'SKU';
    const existentes = await tx
      .select({ sku: variacoes.sku })
      .from(variacoes)
      .where(
        and(
          eq(variacoes.empresaId, empresaId),
          or(
            sql`${variacoes.sku} like ${`${escaparLike(prefixo)}%`}`,
            informados.length ? inArray(variacoes.sku, informados) : undefined,
          ),
        ),
      );
    const ocupados = new Set(existentes.map((e) => e.sku));
    const emUso = informados.find((s) => ocupados.has(s));
    if (emUso) throw new ErroConflito(`O SKU ${emUso} já existe.`, 'SKU_EM_USO');
    informados.forEach((s) => ocupados.add(s));

    return estados.map((e) => {
      if (e.sku) return e.sku;
      const modelos = e.compatibilidades.flatMap((c) =>
        'modeloAparelhoId' in c ? [refs.modelos.get(c.modeloAparelhoId)!.nome] : [],
      );
      const conector = e.compatibilidades.find((c) => 'conectorId' in c);
      const sugestao = sugerirSku({
        produto: produto.nome,
        modelos,
        conector:
          conector && 'conectorId' in conector
            ? refs.conectores.get(conector.conectorId)!.nome
            : null,
        cor: e.corId ? refs.cores.get(e.corId)!.nome : null,
        complemento: e.complemento,
      });
      const livre = skuLivre(sugestao, ocupados);
      ocupados.add(livre);
      return livre;
    });
  }

  private async exigirSkuLivre(tx: Executor, empresaId: string, sku: string, ignorarId: string) {
    const [existente] = await tx
      .select({ id: variacoes.id })
      .from(variacoes)
      .where(
        and(
          eq(variacoes.empresaId, empresaId),
          eq(variacoes.sku, sku),
          ne(variacoes.id, ignorarId),
        ),
      );
    if (existente) throw new ErroConflito(`O SKU ${sku} já existe.`, 'SKU_EM_USO');
  }

  /** Um código de barras não pode estar em outro produto da empresa. */
  private async exigirCodigosLivres(
    tx: Executor,
    empresaId: string,
    produtoId: string,
    codigos: string[],
  ): Promise<void> {
    if (codigos.length === 0) return;
    const [conflito] = await tx
      .select({ codigo: codigosBarras.codigo, produto: produtos.nome, sku: variacoes.sku })
      .from(codigosBarras)
      .innerJoin(variacoes, eq(variacoes.id, codigosBarras.variacaoId))
      .innerJoin(produtos, eq(produtos.id, codigosBarras.produtoId))
      .where(
        and(
          eq(codigosBarras.empresaId, empresaId),
          inArray(codigosBarras.codigo, codigos),
          ne(codigosBarras.produtoId, produtoId),
        ),
      )
      .limit(1);
    if (conflito) {
      throw new ErroConflito(
        `O código ${conflito.codigo} já está no produto "${conflito.produto}" (SKU ${conflito.sku}).`,
        'CODIGO_EM_OUTRO_PRODUTO',
      );
    }
  }

  private proximosCodigosInternos(tx: Executor, quantidade: number): Promise<string[]> {
    return proximosCodigosInternos(tx, quantidade);
  }

  private async estadoAtual(tx: Executor, id: string): Promise<EstadoVariacao> {
    const [v] = await tx.select().from(variacoes).where(eq(variacoes.id, id)).for('update');
    const [compat, codigos] = await Promise.all([
      tx
        .select({
          modeloAparelhoId: compatibilidades.modeloAparelhoId,
          conectorId: compatibilidades.conectorId,
        })
        .from(compatibilidades)
        .where(eq(compatibilidades.variacaoId, id))
        .orderBy(asc(compatibilidades.criadoEm)),
      tx
        .select({ codigo: codigosBarras.codigo })
        .from(codigosBarras)
        .where(eq(codigosBarras.variacaoId, id))
        .orderBy(asc(codigosBarras.tipo), asc(codigosBarras.codigo)),
    ]);
    return {
      sku: v!.sku,
      corId: v!.corId,
      complemento: v!.complemento,
      precoVenda: v!.precoVenda,
      ativo: v!.ativo,
      compatibilidades: compat.map((c) =>
        c.modeloAparelhoId
          ? { modeloAparelhoId: c.modeloAparelhoId }
          : { conectorId: c.conectorId! },
      ),
      codigosBarras: codigos.map((c) => c.codigo),
    };
  }

  private camposAuditaveis(e: EstadoVariacao, refs: Referencias): Record<string, unknown> {
    return {
      sku: e.sku,
      cor: e.corId ? (refs.cores.get(e.corId)?.nome ?? e.corId) : null,
      complemento: e.complemento,
      precoVenda: e.precoVenda,
      ativo: e.ativo,
      compatibilidades: e.compatibilidades
        .map((c) => {
          if ('modeloAparelhoId' in c) {
            const m = refs.modelos.get(c.modeloAparelhoId);
            return m ? `${m.marca} ${m.nome}` : c.modeloAparelhoId;
          }
          return refs.conectores.get(c.conectorId)?.nome ?? c.conectorId;
        })
        .sort(),
    };
  }
}

/** Próximos códigos internos (EAN-13 "20…") da sequência; também usados pelas etiquetas. */
export async function proximosCodigosInternos(tx: Executor, quantidade: number): Promise<string[]> {
  const r = await tx.execute<{ n: string }>(
    sql`select nextval('codigo_interno_seq')::text as n from generate_series(1, ${quantidade})`,
  );
  return r.rows.map((l) => codigoInterno(BigInt(l.n)));
}
