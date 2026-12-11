import { Inject, Injectable } from '@nestjs/common';
import type {
  AtualizarProduto,
  CriarProduto,
  CriarVariacoes,
  FiltroProdutos,
  FornecedorDoProdutoDto,
  FornecedorProdutoEntrada,
  Pagina,
  ProdutoDto,
  ProdutoResumoDto,
  Referencia,
} from '@loja/shared';
import { and, asc, desc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import { diferencas } from '../../comum/auditoria-diff.js';
import { contem, escaparLike } from '../../comum/busca.js';
import type { Contexto } from '../../comum/contexto.js';
import { ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import {
  categorias,
  fornecedores,
  marcas,
  materiais,
  produtos,
  produtosFornecedores,
  variacoes,
} from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import {
  cat,
  comoCodigo,
  consultaItens,
  opcoesEstoque,
  palavrasDaBusca,
  paraVariacaoDto,
  tp,
} from './consultas.js';
import { VariacoesService } from './variacoes.service.js';

interface Classificacao {
  categoriaId: string;
  tipoId: string | null;
  marcaId: string | null;
  materialId: string | null;
}

interface CategoriaRegras {
  id: string;
  nome: string;
  exigeCompatibilidade: boolean;
  usaCor: boolean;
}

const ref = (id: string | null, nome: string | null): Referencia | null =>
  id ? { id, nome: nome! } : null;

@Injectable()
export class ProdutosService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly auditoria: AuditoriaService,
    private readonly variacoes: VariacoesService,
  ) {}

  /* ── Consulta ────────────────────────────────────────────────────────── */

  /** Lista de produtos (a linha), com quantidade de variações, faixa de preço e fornecedor. */
  async listar(ctx: Contexto, filtro: FiltroProdutos): Promise<Pagina<ProdutoResumoDto>> {
    const c: SQL[] = [eq(produtos.empresaId, ctx.empresaId)];
    if (filtro.ativo !== undefined) c.push(eq(produtos.ativo, filtro.ativo));
    if (filtro.categoriaId) c.push(eq(produtos.categoriaId, filtro.categoriaId));
    if (filtro.tipoId) c.push(eq(produtos.tipoId, filtro.tipoId));
    if (filtro.marcaId) c.push(eq(produtos.marcaId, filtro.marcaId));
    if (filtro.materialId) c.push(eq(produtos.materialId, filtro.materialId));
    if (filtro.fornecedorId) {
      c.push(sql`exists (select 1 from produtos_fornecedores pf
        where pf.produto_id = ${produtos.id} and pf.fornecedor_id = ${filtro.fornecedorId})`);
    }
    if (filtro.busca) {
      const texto = sql`concat_ws(' ', ${produtos.nomeChave}, ${cat.nomeChave}, ${tp.nomeChave},
        ${marcas.nomeChave}, ${materiais.nomeChave})`;
      const tokens = palavrasDaBusca(filtro.busca);
      const codigo = comoCodigo(filtro.busca);
      const alternativas: SQL[] = [];
      if (tokens.length)
        alternativas.push(and(...tokens.map((t) => sql`${texto} like ${contem(t)}`))!);
      if (codigo) {
        alternativas.push(sql`exists (select 1 from variacoes v
          where v.produto_id = ${produtos.id}
            and (v.sku like ${`${escaparLike(codigo)}%`}
                 or exists (select 1 from codigos_barras cb where cb.variacao_id = v.id and cb.codigo = ${codigo})))`);
      }
      if (alternativas.length) c.push(sql`(${sql.join(alternativas, sql` or `)})`);
    }
    const onde = and(...c);

    const consulta = this.banco
      .select({
        id: produtos.id,
        nome: produtos.nome,
        precoVenda: produtos.precoVenda,
        ativo: produtos.ativo,
        categoriaId: cat.id,
        categoriaNome: cat.nome,
        tipoId: tp.id,
        tipoNome: tp.nome,
        marcaId: marcas.id,
        marcaNome: marcas.nome,
        total: sql<number>`(select count(*)::int from variacoes v where v.produto_id = ${produtos.id})`,
        ativas: sql<number>`(select count(*)::int from variacoes v where v.produto_id = ${produtos.id} and v.ativo)`,
        precoMinimo: sql<number | null>`(select min(coalesce(v.preco_venda, ${produtos.precoVenda}))
          from variacoes v where v.produto_id = ${produtos.id} and v.ativo)`,
        precoMaximo: sql<number | null>`(select max(coalesce(v.preco_venda, ${produtos.precoVenda}))
          from variacoes v where v.produto_id = ${produtos.id} and v.ativo)`,
        fornecedorPrincipal: sql<Referencia | null>`(select json_build_object('id', f.id,
            'nome', coalesce(f.nome_fantasia, f.razao_social))
          from produtos_fornecedores pf join fornecedores f on f.id = pf.fornecedor_id
          where pf.produto_id = ${produtos.id} and pf.principal)`,
      })
      .from(produtos)
      .innerJoin(cat, eq(cat.id, produtos.categoriaId))
      .leftJoin(tp, eq(tp.id, produtos.tipoId))
      .leftJoin(marcas, eq(marcas.id, produtos.marcaId))
      .leftJoin(materiais, eq(materiais.id, produtos.materialId))
      .where(onde);

    const [linhas, [contagem]] = await Promise.all([
      consulta
        .orderBy(asc(produtos.nomeChave), asc(produtos.id))
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco
        .select({ total: sql<number>`count(*)::int` })
        .from(produtos)
        .innerJoin(cat, eq(cat.id, produtos.categoriaId))
        .leftJoin(tp, eq(tp.id, produtos.tipoId))
        .leftJoin(marcas, eq(marcas.id, produtos.marcaId))
        .leftJoin(materiais, eq(materiais.id, produtos.materialId))
        .where(onde),
    ]);
    return {
      itens: linhas.map((l) => ({
        id: l.id,
        nome: l.nome,
        categoria: { id: l.categoriaId, nome: l.categoriaNome },
        tipo: ref(l.tipoId, l.tipoNome),
        marca: ref(l.marcaId, l.marcaNome),
        precoVenda: l.precoVenda,
        ativo: l.ativo,
        variacoes: { total: l.total, ativas: l.ativas },
        precoMinimo: l.precoMinimo,
        precoMaximo: l.precoMaximo,
        fornecedorPrincipal: l.fornecedorPrincipal,
      })),
      total: contagem!.total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  async obter(ctx: Contexto, id: string, executor: Executor = this.banco): Promise<ProdutoDto> {
    const [p] = await executor
      .select({
        id: produtos.id,
        nome: produtos.nome,
        descricao: produtos.descricao,
        precoVenda: produtos.precoVenda,
        ncm: produtos.ncm,
        ativo: produtos.ativo,
        criadoEm: produtos.criadoEm,
        categoriaId: cat.id,
        categoriaNome: cat.nome,
        exigeCompatibilidade: cat.exigeCompatibilidade,
        usaCor: cat.usaCor,
        tipoId: tp.id,
        tipoNome: tp.nome,
        marcaId: marcas.id,
        marcaNome: marcas.nome,
        materialId: materiais.id,
        materialNome: materiais.nome,
      })
      .from(produtos)
      .innerJoin(cat, eq(cat.id, produtos.categoriaId))
      .leftJoin(tp, eq(tp.id, produtos.tipoId))
      .leftJoin(marcas, eq(marcas.id, produtos.marcaId))
      .leftJoin(materiais, eq(materiais.id, produtos.materialId))
      .where(and(eq(produtos.id, id), eq(produtos.empresaId, ctx.empresaId)));
    if (!p) throw new ErroNaoEncontrado('Produto');

    const [vinculos, linhasVariacoes] = await Promise.all([
      this.fornecedoresDo(executor, id),
      consultaItens(executor, ctx.lojaId)
        .where(eq(variacoes.produtoId, id))
        .orderBy(asc(variacoes.sku)),
    ]);
    return {
      id: p.id,
      nome: p.nome,
      categoria: {
        id: p.categoriaId,
        nome: p.categoriaNome,
        exigeCompatibilidade: p.exigeCompatibilidade,
        usaCor: p.usaCor,
      },
      tipo: ref(p.tipoId, p.tipoNome),
      marca: ref(p.marcaId, p.marcaNome),
      material: ref(p.materialId, p.materialNome),
      descricao: p.descricao,
      precoVenda: p.precoVenda,
      ncm: p.ncm,
      ativo: p.ativo,
      fornecedores: vinculos,
      variacoes: linhasVariacoes.map((l) => paraVariacaoDto(l, opcoesEstoque(ctx))),
      criadoEm: p.criadoEm.toISOString(),
    };
  }

  /* ── Gravação ────────────────────────────────────────────────────────── */

  /** Cria o produto já com fornecedores e variações (ex.: a grade montada na tela), tudo ou nada. */
  async criar(ctx: Contexto, dados: CriarProduto): Promise<ProdutoDto> {
    return this.banco.transaction(async (tx) => (await this.criarEm(tx, ctx, dados)).produto);
  }

  /** Cria o produto na transação de quem chama (usado também pela importação de planilha). */
  async criarEm(
    tx: Executor,
    ctx: Contexto,
    dados: CriarProduto,
  ): Promise<{ produto: ProdutoDto; variacaoIds: string[] }> {
    const categoria = await this.validarClassificacao(tx, ctx, dados);
    await this.validarFornecedores(tx, ctx, dados.fornecedores, []);
    const [criado] = await tx
      .insert(produtos)
      .values({
        empresaId: ctx.empresaId,
        nome: dados.nome,
        categoriaId: dados.categoriaId,
        tipoId: dados.tipoId,
        marcaId: dados.marcaId,
        materialId: dados.materialId,
        descricao: dados.descricao,
        precoVenda: dados.precoVenda,
        ncm: dados.ncm,
      })
      .returning({ id: produtos.id });
    const id = criado!.id;
    await this.gravarFornecedores(tx, id, dados.fornecedores);
    const variacaoIds = await this.variacoes.inserir(
      tx,
      ctx,
      {
        id,
        nome: dados.nome,
        categoriaNome: categoria.nome,
        exigeCompatibilidade: categoria.exigeCompatibilidade,
        usaCor: categoria.usaCor,
      },
      dados.variacoes,
    );
    const dto = await this.obter(ctx, id, tx);
    await this.auditoria.registrar(tx, ctx, {
      entidade: 'produto',
      entidadeId: id,
      acao: 'CRIAR',
      depois: { ...camposAuditaveis(dto), variacoes: dto.variacoes.length },
    });
    return { produto: dto, variacaoIds };
  }

  async atualizar(ctx: Contexto, id: string, dados: AtualizarProduto): Promise<ProdutoDto> {
    return this.banco.transaction(async (tx) => {
      const base = await this.variacoes.travarProduto(tx, ctx, id);
      const [atual] = await tx.select().from(produtos).where(eq(produtos.id, id));
      const antes = await this.obter(ctx, id, tx);

      const trocouCategoria =
        dados.categoriaId !== undefined && dados.categoriaId !== atual!.categoriaId;
      const classificacao: Classificacao = {
        categoriaId: dados.categoriaId ?? atual!.categoriaId,
        // Tipo é da categoria: ao trocar a categoria sem informar o tipo, ele fica vazio.
        tipoId: dados.tipoId !== undefined ? dados.tipoId : trocouCategoria ? null : atual!.tipoId,
        marcaId: dados.marcaId !== undefined ? dados.marcaId : atual!.marcaId,
        materialId: dados.materialId !== undefined ? dados.materialId : atual!.materialId,
      };
      const categoria = await this.validarClassificacao(tx, ctx, classificacao, atual);
      if (trocouCategoria) {
        await this.variacoes.exigirCompativeisComCategoria(tx, {
          ...base,
          categoriaNome: categoria.nome,
          exigeCompatibilidade: categoria.exigeCompatibilidade,
          usaCor: categoria.usaCor,
        });
      }
      if (dados.fornecedores) {
        await this.validarFornecedores(
          tx,
          ctx,
          dados.fornecedores,
          antes.fornecedores.map((f) => f.fornecedor.id),
        );
        await this.gravarFornecedores(tx, id, dados.fornecedores);
      }

      await tx
        .update(produtos)
        .set({
          ...classificacao,
          nome: dados.nome,
          descricao: dados.descricao,
          precoVenda: dados.precoVenda,
          ncm: dados.ncm,
          ativo: dados.ativo,
        })
        .where(eq(produtos.id, id));

      const depois = await this.obter(ctx, id, tx);
      const diff = diferencas(camposAuditaveis(antes), camposAuditaveis(depois));
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'produto',
          entidadeId: id,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return depois;
    });
  }

  /** Acrescenta variações (ex.: modelos novos de aparelho) a um produto existente. */
  async adicionarVariacoes(ctx: Contexto, id: string, dados: CriarVariacoes): Promise<ProdutoDto> {
    return this.banco.transaction(async (tx) => {
      await this.adicionarVariacoesEm(tx, ctx, id, dados.variacoes);
      return this.obter(ctx, id, tx);
    });
  }

  /** Acrescenta variações na transação de quem chama; devolve os ids criados, em ordem. */
  async adicionarVariacoesEm(
    tx: Executor,
    ctx: Contexto,
    id: string,
    variacoes: CriarVariacoes['variacoes'],
  ): Promise<string[]> {
    const base = await this.variacoes.travarProduto(tx, ctx, id);
    return this.variacoes.inserir(tx, ctx, base, variacoes);
  }

  /* ── Auxiliares ──────────────────────────────────────────────────────── */

  /**
   * Categoria (raiz), tipo (filho dela), marca e material da empresa. Itens inativos só são
   * aceitos se já estavam no produto (`anterior`).
   */
  private async validarClassificacao(
    tx: Executor,
    ctx: Contexto,
    alvo: Classificacao,
    anterior?: Classificacao,
  ): Promise<CategoriaRegras> {
    const novo = (campo: keyof Classificacao) => anterior?.[campo] !== alvo[campo];
    const ids = [alvo.categoriaId, alvo.tipoId].filter((x): x is string => !!x);
    const linhas = await tx
      .select()
      .from(categorias)
      .where(and(eq(categorias.empresaId, ctx.empresaId), inArray(categorias.id, ids)));
    const categoria = linhas.find((l) => l.id === alvo.categoriaId);
    if (!categoria) throw new ErroRegraNegocio('CATEGORIA_INVALIDA', 'Categoria inexistente.');
    if (categoria.categoriaPaiId !== null) {
      throw new ErroRegraNegocio(
        'CATEGORIA_INVALIDA',
        'Informe a categoria (ex.: Capinhas) em "categoria" e o tipo (ex.: Anti Impacto) em "tipo".',
      );
    }
    if (!categoria.ativo && novo('categoriaId')) {
      throw new ErroRegraNegocio(
        'CATEGORIA_INATIVA',
        `A categoria ${categoria.nome} está inativa.`,
      );
    }
    if (alvo.tipoId) {
      const tipo = linhas.find((l) => l.id === alvo.tipoId);
      if (!tipo || tipo.categoriaPaiId !== categoria.id) {
        throw new ErroRegraNegocio(
          'TIPO_INVALIDO',
          `O tipo informado não pertence à categoria ${categoria.nome}.`,
        );
      }
      if (!tipo.ativo && novo('tipoId')) {
        throw new ErroRegraNegocio('TIPO_INATIVO', `O tipo ${tipo.nome} está inativo.`);
      }
    }
    for (const [campo, tabela, rotulo] of [
      ['marcaId', marcas, 'Marca'],
      ['materialId', materiais, 'Material'],
    ] as const) {
      const valor = alvo[campo];
      if (!valor) continue;
      const [item] = await tx
        .select({ nome: tabela.nome, ativo: tabela.ativo })
        .from(tabela)
        .where(and(eq(tabela.id, valor), eq(tabela.empresaId, ctx.empresaId)));
      const codigo = rotulo === 'Marca' ? 'MARCA' : 'MATERIAL';
      if (!item) throw new ErroRegraNegocio(`${codigo}_INVALIDO`, `${rotulo} inexistente.`);
      if (!item.ativo && novo(campo)) {
        throw new ErroRegraNegocio(`${codigo}_INATIVO`, `${rotulo} ${item.nome} está inativo(a).`);
      }
    }
    return categoria;
  }

  private async validarFornecedores(
    tx: Executor,
    ctx: Contexto,
    lista: FornecedorProdutoEntrada[],
    jaVinculados: string[],
  ): Promise<void> {
    if (lista.length === 0) return;
    const linhas = await tx
      .select({ id: fornecedores.id, nome: fornecedores.razaoSocial, ativo: fornecedores.ativo })
      .from(fornecedores)
      .where(
        and(
          eq(fornecedores.empresaId, ctx.empresaId),
          inArray(
            fornecedores.id,
            lista.map((f) => f.fornecedorId),
          ),
        ),
      );
    const porId = new Map(linhas.map((l) => [l.id, l]));
    for (const f of lista) {
      const fornecedor = porId.get(f.fornecedorId);
      if (!fornecedor) throw new ErroRegraNegocio('FORNECEDOR_INVALIDO', 'Fornecedor inexistente.');
      if (!fornecedor.ativo && !jaVinculados.includes(f.fornecedorId)) {
        throw new ErroRegraNegocio(
          'FORNECEDOR_INATIVO',
          `O fornecedor ${fornecedor.nome} está inativo.`,
        );
      }
    }
  }

  /** Substitui os fornecedores do produto. Sem principal marcado, o primeiro vira o principal. */
  private async gravarFornecedores(
    tx: Executor,
    produtoId: string,
    lista: FornecedorProdutoEntrada[],
  ): Promise<void> {
    await tx.delete(produtosFornecedores).where(eq(produtosFornecedores.produtoId, produtoId));
    if (lista.length === 0) return;
    const temPrincipal = lista.some((f) => f.principal);
    await tx.insert(produtosFornecedores).values(
      lista.map((f, i) => ({
        produtoId,
        fornecedorId: f.fornecedorId,
        principal: temPrincipal ? f.principal : i === 0,
        codigoFornecedor: f.codigoFornecedor,
      })),
    );
  }

  private async fornecedoresDo(
    executor: Executor,
    produtoId: string,
  ): Promise<FornecedorDoProdutoDto[]> {
    const linhas = await executor
      .select({
        id: fornecedores.id,
        nome: sql<string>`coalesce(${fornecedores.nomeFantasia}, ${fornecedores.razaoSocial})`,
        principal: produtosFornecedores.principal,
        codigoFornecedor: produtosFornecedores.codigoFornecedor,
      })
      .from(produtosFornecedores)
      .innerJoin(fornecedores, eq(fornecedores.id, produtosFornecedores.fornecedorId))
      .where(eq(produtosFornecedores.produtoId, produtoId))
      .orderBy(desc(produtosFornecedores.principal), asc(fornecedores.razaoSocial));
    return linhas.map((l) => ({
      fornecedor: { id: l.id, nome: l.nome },
      principal: l.principal,
      codigoFornecedor: l.codigoFornecedor,
    }));
  }
}

function camposAuditaveis(p: ProdutoDto): Record<string, unknown> {
  return {
    nome: p.nome,
    categoria: p.categoria.nome,
    tipo: p.tipo?.nome ?? null,
    marca: p.marca?.nome ?? null,
    material: p.material?.nome ?? null,
    descricao: p.descricao,
    precoVenda: p.precoVenda,
    ncm: p.ncm,
    ativo: p.ativo,
    fornecedores: p.fornecedores.map(
      (f) =>
        `${f.fornecedor.nome}${f.principal ? ' (principal)' : ''}${f.codigoFornecedor ? ` [${f.codigoFornecedor}]` : ''}`,
    ),
  };
}
