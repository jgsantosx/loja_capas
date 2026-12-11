import { Inject, Injectable } from '@nestjs/common';
import {
  type CompatibilidadeEntrada,
  type CriarProduto,
  codigoBarrasSchema,
  criarProdutoSchema,
  type Importacao,
  type LinhaImportadaDto,
  lerQuantidadePlanilha,
  lerValorPlanilha,
  normalizarChave,
  type ResultadoImportacaoDto,
  type SituacaoLinhaImportacao,
  separarAparelhos,
  skuSchema,
} from '@loja/shared';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Contexto } from '../../comum/contexto.js';
import { ErroAplicacao, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import {
  categorias,
  codigosBarras,
  conectores,
  cores,
  estoques,
  marcasAparelho,
  modelosAparelho,
  modelosApelidos,
  produtos,
  variacoes,
} from '../../db/schema/index.js';
import { VARIACAO_ID } from '../produtos/consultas.js';
import { ProdutosService } from '../produtos/produtos.service.js';
import { alvoDe, chaveCombinacao } from '../produtos/variacoes.service.js';
import { exigirLoja } from './comum.js';
import { InventariosService } from './inventarios.service.js';

type Linha = Importacao['linhas'][number];

interface CategoriaRef {
  id: string;
  nome: string;
  ativo: boolean;
}

/** Cadastros já existentes, carregados de uma vez para analisar todas as linhas. */
interface Referencias {
  categorias: Map<string, CategoriaRef>;
  /** `${categoriaId}|${chave do tipo}` → id. */
  tipos: Map<string, string>;
  cores: Map<string, string>;
  /** Nome (com ou sem marca, ou apelido) → alvos de compatibilidade (vários = ambíguo). */
  aparelhos: Map<string, CompatibilidadeEntrada[]>;
  /** `${categoriaId}|${chave do nome}` → produtos com esse nome. */
  produtos: Map<string, { id: string; nome: string }[]>;
  /** produtoId → chave de combinação → variação ativa. */
  combinacoes: Map<string, Map<string, { id: string; sku: string }>>;
  porSku: Map<string, { id: string; sku: string; produto: string }>;
  porCodigo: Map<string, { id: string; sku: string; produto: string }[]>;
}

/** O que se sabe de uma linha depois de analisada. */
interface Plano {
  linha: number;
  erros: string[];
  situacao: Exclude<SituacaoLinhaImportacao, 'ERRO'>;
  produtoNome: string | null;
  sku: string | null;
  variacaoId: string | null;
  quantidade: number | null;
  custo: number | null;
  /** Para itens novos: o grupo (produto) e a variação a criar. */
  grupo: string | null;
  produtoId: string | null;
  categoriaId: string | null;
  tipoId: string | null;
  precoVenda: number | null;
  corId: string | null;
  complemento: string | null;
  compatibilidades: CompatibilidadeEntrada[];
  codigoBarras: string | null;
  chave: string | null;
}

/** Interrompe a transação de propósito (simulação, ou erro achado no meio). */
class Desfazer extends Error {
  constructor(readonly resultado: ResultadoImportacaoDto | null) {
    super('desfazer');
  }
}

const chaveCompacta = (texto: string) => normalizarChave(texto).replace(/\s/g, '');

@Injectable()
export class ImportacaoService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly produtos: ProdutosService,
    private readonly inventarios: InventariosService,
  ) {}

  /** Analisa e executa tudo, mas desfaz no fim: mostra exatamente o que a importação faria. */
  simular(ctx: Contexto, dados: Importacao): Promise<ResultadoImportacaoDto> {
    return this.processar(ctx, dados, false);
  }

  /** Grava tudo ou nada: com qualquer linha com erro, nada é gravado. */
  importar(ctx: Contexto, dados: Importacao): Promise<ResultadoImportacaoDto> {
    return this.processar(ctx, dados, true);
  }

  private async processar(
    ctx: Contexto,
    dados: Importacao,
    aplicar: boolean,
  ): Promise<ResultadoImportacaoDto> {
    const lojaId = exigirLoja(ctx);
    const refs = await this.referencias(this.banco, ctx, dados.linhas);
    const planos = dados.linhas.map((l) => this.analisar(l, refs));
    this.marcarRepetidas(planos);

    try {
      return await this.banco.transaction(async (tx) => {
        await this.cadastrar(tx, ctx, planos);
        if (planos.some((p) => p.erros.length > 0)) throw new Desfazer(null);

        const saldos = await this.saldos(tx, lojaId, planos);
        const alterados = planos.filter(
          (p) => p.quantidade !== null && p.quantidade !== (saldos.get(p.variacaoId!) ?? 0),
        );
        const inventario =
          alterados.length > 0
            ? await this.inventarios.registrarContagem(
                tx,
                ctx,
                `Importação de planilha${dados.arquivo ? ` (${dados.arquivo})` : ''}`,
                alterados.map((p) => ({
                  variacaoId: p.variacaoId!,
                  quantidade: p.quantidade!,
                  custoUnitario: p.custo,
                })),
              )
            : null;
        const resultado = this.resultado(planos, saldos, aplicar, inventario);
        if (!aplicar) throw new Desfazer(resultado);
        return resultado;
      });
    } catch (e) {
      if (!(e instanceof Desfazer)) throw e;
      if (e.resultado) return e.resultado;
    }
    // Houve erro: o relatório mostra o saldo atual dos itens que já existem.
    const resultado = this.resultado(
      planos,
      await this.saldos(this.banco, lojaId, planos),
      false,
      null,
    );
    if (aplicar) {
      throw new ErroRegraNegocio(
        'IMPORTACAO_COM_ERROS',
        `${resultado.resumo.comErro} linha(s) com erro. Nada foi gravado: corrija a planilha e simule de novo.`,
        resultado,
      );
    }
    return resultado;
  }

  /* ── Análise de cada linha ───────────────────────────────────────────── */

  private analisar(l: Linha, refs: Referencias): Plano {
    const erros: string[] = [];
    const p: Plano = {
      linha: l.linha,
      erros,
      situacao: 'PRODUTO_NOVO',
      produtoNome: l.produto ?? null,
      sku: null,
      variacaoId: null,
      quantidade: null,
      custo: null,
      grupo: null,
      produtoId: null,
      categoriaId: null,
      tipoId: null,
      precoVenda: null,
      corId: null,
      complemento: l.complemento ?? null,
      compatibilidades: [],
      codigoBarras: null,
      chave: null,
    };

    if (l.quantidade !== undefined) {
      p.quantidade = lerQuantidadePlanilha(l.quantidade);
      if (p.quantidade === null) {
        erros.push(`Quantidade inválida: "${l.quantidade}". Use um número inteiro de 0 a 100.000.`);
      }
    }
    if (l.custo !== undefined) {
      p.custo = lerValorPlanilha(l.custo);
      if (p.custo === null) erros.push(`Custo inválido: "${l.custo}". Use o formato 12,50.`);
    }
    if (l.precoVenda !== undefined) {
      p.precoVenda = lerValorPlanilha(l.precoVenda);
      if (p.precoVenda === null) {
        erros.push(`Preço de venda inválido: "${l.precoVenda}". Use o formato 49,90.`);
      }
    }
    if (l.sku !== undefined) {
      const r = skuSchema.safeParse(l.sku);
      if (r.success) p.sku = r.data;
      else erros.push(`SKU inválido: "${l.sku}". Use letras, números, "-", "." ou "/".`);
    }
    if (l.codigoBarras !== undefined) {
      const r = codigoBarrasSchema.safeParse(l.codigoBarras);
      if (r.success) p.codigoBarras = r.data;
      else erros.push(`Código de barras inválido: "${l.codigoBarras}".`);
    }

    // Item que já existe: pelo SKU, ou pelo código de barras (se for de um item só).
    const existente =
      (p.sku ? refs.porSku.get(p.sku) : undefined) ??
      (!p.sku && p.codigoBarras && refs.porCodigo.get(p.codigoBarras)?.length === 1
        ? refs.porCodigo.get(p.codigoBarras)![0]
        : undefined);
    if (existente) {
      return {
        ...p,
        situacao: 'EXISTENTE',
        produtoNome: existente.produto,
        sku: existente.sku,
        variacaoId: existente.id,
      };
    }

    // Item novo: precisa de produto e categoria; cor e aparelhos precisam estar cadastrados.
    const nome = l.produto;
    if (!nome) erros.push('Informe o nome do produto.');
    else if (nome.length < 2 || nome.length > 120) {
      erros.push('O nome do produto deve ter de 2 a 120 caracteres.');
    }
    let categoria: CategoriaRef | undefined;
    if (!l.categoria) erros.push('Informe a categoria.');
    else {
      categoria = refs.categorias.get(normalizarChave(l.categoria));
      if (!categoria) {
        erros.push(`Categoria "${l.categoria}" não cadastrada. Confira o nome ou cadastre antes.`);
      } else if (!categoria.ativo) {
        erros.push(`A categoria ${categoria.nome} está inativa.`);
      } else {
        p.categoriaId = categoria.id;
      }
    }
    if (l.tipo && categoria) {
      p.tipoId = refs.tipos.get(`${categoria.id}|${normalizarChave(l.tipo)}`) ?? null;
      if (!p.tipoId) erros.push(`Tipo "${l.tipo}" não existe na categoria ${categoria.nome}.`);
    }
    if (l.cor) {
      p.corId = refs.cores.get(normalizarChave(l.cor)) ?? null;
      if (!p.corId) erros.push(`Cor "${l.cor}" não cadastrada.`);
    }
    if (p.complemento && p.complemento.length > 40) {
      erros.push('O complemento deve ter até 40 caracteres.');
    }
    const alvos = new Set<string>();
    for (const aparelho of l.modelos ? separarAparelhos(l.modelos) : []) {
      const achados =
        refs.aparelhos.get(normalizarChave(aparelho)) ??
        refs.aparelhos.get(chaveCompacta(aparelho));
      if (!achados) erros.push(`Aparelho "${aparelho}" não encontrado.`);
      else if (achados.length > 1) {
        erros.push(
          `Aparelho "${aparelho}" corresponde a mais de um modelo: escreva também a marca.`,
        );
      } else if (!alvos.has(alvoDe(achados[0]!))) {
        alvos.add(alvoDe(achados[0]!));
        p.compatibilidades.push(achados[0]!);
      }
    }
    if (erros.length > 0 || !nome || !categoria) return p;

    p.chave = chaveCombinacao(p, [...alvos]);
    const homonimos = refs.produtos.get(`${categoria.id}|${normalizarChave(nome)}`) ?? [];
    if (homonimos.length > 1) {
      erros.push(
        `Há ${homonimos.length} produtos "${nome}" em ${categoria.nome}: use a coluna SKU para indicar o item.`,
      );
      return p;
    }
    const [produto] = homonimos;
    if (produto) {
      const igual = refs.combinacoes.get(produto.id)?.get(p.chave);
      if (igual) {
        return {
          ...p,
          situacao: 'EXISTENTE',
          produtoNome: produto.nome,
          sku: igual.sku,
          variacaoId: igual.id,
        };
      }
      return {
        ...p,
        situacao: 'VARIACAO_NOVA',
        produtoNome: produto.nome,
        produtoId: produto.id,
        grupo: `P|${produto.id}`,
      };
    }
    if (p.precoVenda === null) erros.push('Informe o preço de venda (o produto é novo).');
    return { ...p, grupo: `N|${categoria.id}|${normalizarChave(nome)}` };
  }

  /** O mesmo item (ou o mesmo SKU novo) em duas linhas: a segunda é recusada. */
  private marcarRepetidas(planos: Plano[]) {
    const vistos = new Map<string, number>();
    const marcar = (p: Plano, chave: string, mensagem: (linha: number) => string) => {
      const anterior = vistos.get(chave);
      if (anterior === undefined) vistos.set(chave, p.linha);
      else {
        p.erros.push(mensagem(anterior));
        // Fica fora do produto: a linha original segue sendo cadastrada (e conferida).
        p.grupo = null;
      }
    };
    for (const p of planos) {
      if (p.erros.length > 0) continue;
      if (p.situacao === 'EXISTENTE') {
        marcar(p, `V|${p.variacaoId}`, (n) => `Repete o item da linha ${n} (SKU ${p.sku}).`);
      } else {
        marcar(
          p,
          `C|${p.grupo}|${p.chave}`,
          (n) => `Repete a linha ${n}: mesmo produto, cor, complemento e aparelhos.`,
        );
        if (p.sku) marcar(p, `S|${p.sku}`, (n) => `O SKU ${p.sku} já aparece na linha ${n}.`);
      }
    }
  }

  /* ── Cadastro dos itens novos ────────────────────────────────────────── */

  /**
   * Cadastra cada produto novo (e as variações novas de produtos existentes) pelo mesmo serviço
   * da tela de cadastro, cada um num ponto de salvamento: um erro marca as linhas daquele
   * produto e a análise segue para os demais.
   */
  private async cadastrar(tx: Executor, ctx: Contexto, planos: Plano[]) {
    const grupos = new Map<string, Plano[]>();
    for (const p of planos) {
      if (p.situacao === 'EXISTENTE' || !p.grupo) continue;
      grupos.set(p.grupo, [...(grupos.get(p.grupo) ?? []), p]);
    }
    for (const linhas of grupos.values()) {
      const comErro = linhas.find((l) => l.erros.length > 0);
      if (comErro) {
        for (const l of linhas) {
          if (l.erros.length === 0)
            l.erros.push(`Corrija a linha ${comErro.linha} (mesmo produto).`);
        }
        continue;
      }
      const [primeira] = linhas as [Plano, ...Plano[]];
      const precoProduto = primeira.precoVenda;
      const variacoesNovas = linhas.map((l) => ({
        sku: l.sku ?? undefined,
        corId: l.corId,
        complemento: l.complemento,
        precoVenda: l.precoVenda !== null && l.precoVenda !== precoProduto ? l.precoVenda : null,
        compatibilidades: l.compatibilidades,
        codigosBarras: l.codigoBarras ? [l.codigoBarras] : [],
        gerarCodigoInterno: false,
      }));
      try {
        const ids = await tx.transaction(async (sp) => {
          if (primeira.produtoId) {
            return this.produtos.adicionarVariacoesEm(sp, ctx, primeira.produtoId, variacoesNovas);
          }
          const dados: CriarProduto = criarProdutoSchema.parse({
            nome: primeira.produtoNome!,
            categoriaId: primeira.categoriaId!,
            tipoId: linhas.find((l) => l.tipoId)?.tipoId ?? null,
            precoVenda: precoProduto!,
            variacoes: variacoesNovas,
          });
          return (await this.produtos.criarEm(sp, ctx, dados)).variacaoIds;
        });
        linhas.forEach((l, i) => (l.variacaoId = ids[i]!));
      } catch (e) {
        if (e instanceof z.ZodError) this.atribuirErro(linhas, z.prettifyError(e));
        else if (e instanceof ErroAplicacao) this.atribuirErro(linhas, e.message);
        else throw e;
      }
    }
    const criados = planos.filter((p) => p.situacao !== 'EXISTENTE' && p.variacaoId);
    if (criados.length > 0) {
      const skus = await tx
        .select({ id: variacoes.id, sku: variacoes.sku })
        .from(variacoes)
        .where(
          inArray(
            variacoes.id,
            criados.map((p) => p.variacaoId!),
          ),
        );
      const porId = new Map(skus.map((s) => [s.id, s.sku]));
      for (const p of criados) p.sku = porId.get(p.variacaoId!)!;
    }
  }

  /**
   * As mensagens do cadastro citam a variação pelo SKU ou pela posição ("Variação nº 2: …"):
   * o erro vai para a linha certa; as outras do mesmo produto apontam para ela.
   */
  private atribuirErro(linhas: Plano[], mensagem: string) {
    const m = /^Variação (?:nº (\d+)|(\S+)): (.+)$/s.exec(mensagem);
    const culpada = m
      ? m[1]
        ? linhas[Number(m[1]) - 1]
        : linhas.find((l) => l.sku === m[2])
      : undefined;
    if (!culpada) {
      for (const l of linhas) l.erros.push(mensagem);
      return;
    }
    culpada.erros.push(m![3]!);
    for (const l of linhas) {
      if (l !== culpada) l.erros.push(`Corrija a linha ${culpada.linha} (mesmo produto).`);
    }
  }

  /* ── Consultas ───────────────────────────────────────────────────────── */

  private async saldos(executor: Executor, lojaId: string, planos: Plano[]) {
    const ids = planos.filter((p) => p.variacaoId).map((p) => p.variacaoId!);
    if (ids.length === 0) return new Map<string, number>();
    const linhas = await executor
      .select({ id: estoques.variacaoId, quantidade: estoques.quantidade })
      .from(estoques)
      .where(and(eq(estoques.lojaId, lojaId), inArray(estoques.variacaoId, ids)));
    return new Map(linhas.map((l) => [l.id, l.quantidade]));
  }

  private resultado(
    planos: Plano[],
    saldos: Map<string, number>,
    aplicada: boolean,
    inventario: { id: string; numero: number } | null,
  ): ResultadoImportacaoDto {
    const linhas: LinhaImportadaDto[] = planos.map((p) => {
      const existe = p.situacao === 'EXISTENTE';
      const atual = existe ? (saldos.get(p.variacaoId!) ?? 0) : 0;
      return {
        linha: p.linha,
        situacao: p.erros.length > 0 ? 'ERRO' : p.situacao,
        produto: p.produtoNome,
        sku: p.erros.length > 0 && !existe ? null : p.sku,
        // Na simulação, o item novo não chega a existir.
        variacaoId: existe || aplicada ? p.variacaoId : null,
        estoqueAtual: p.quantidade === null ? null : atual,
        estoqueNovo: p.quantidade,
        erros: p.erros,
      };
    });
    const validas = linhas.filter((l) => l.situacao !== 'ERRO');
    return {
      aplicada,
      resumo: {
        linhas: linhas.length,
        produtosNovos: new Set(
          planos
            .filter((p) => p.situacao === 'PRODUTO_NOVO' && p.erros.length === 0)
            .map((p) => p.grupo),
        ).size,
        variacoesNovas: validas.filter((l) => l.situacao !== 'EXISTENTE').length,
        existentes: validas.filter((l) => l.situacao === 'EXISTENTE').length,
        comErro: linhas.length - validas.length,
        saldosAlterados: validas.filter(
          (l) => l.estoqueNovo !== null && l.estoqueNovo !== l.estoqueAtual,
        ).length,
      },
      linhas,
      inventario,
    };
  }

  private async referencias(
    executor: Executor,
    ctx: Contexto,
    linhas: Linha[],
  ): Promise<Referencias> {
    const empresaId = ctx.empresaId;
    const skus = new Set<string>();
    const codigos = new Set<string>();
    const nomes = new Set<string>();
    for (const l of linhas) {
      const sku = l.sku ? skuSchema.safeParse(l.sku) : null;
      if (sku?.success) skus.add(sku.data);
      const codigo = l.codigoBarras ? codigoBarrasSchema.safeParse(l.codigoBarras) : null;
      if (codigo?.success) codigos.add(codigo.data);
      if (l.produto) nomes.add(normalizarChave(l.produto));
    }

    const [listaCategorias, listaCores, listaModelos, listaApelidos, listaConectores] =
      await Promise.all([
        executor
          .select({
            id: categorias.id,
            paiId: categorias.categoriaPaiId,
            nome: categorias.nome,
            ativo: categorias.ativo,
          })
          .from(categorias)
          .where(eq(categorias.empresaId, empresaId)),
        executor
          .select({ id: cores.id, nome: cores.nome })
          .from(cores)
          .where(and(eq(cores.empresaId, empresaId), eq(cores.ativo, true))),
        executor
          .select({
            id: modelosAparelho.id,
            nome: modelosAparelho.nome,
            marca: marcasAparelho.nome,
          })
          .from(modelosAparelho)
          .innerJoin(marcasAparelho, eq(marcasAparelho.id, modelosAparelho.marcaAparelhoId))
          .where(
            and(
              eq(modelosAparelho.ativo, true),
              or(isNull(modelosAparelho.empresaId), eq(modelosAparelho.empresaId, empresaId)),
            ),
          ),
        executor
          .select({ modeloId: modelosApelidos.modeloId, apelido: modelosApelidos.apelido })
          .from(modelosApelidos)
          .where(or(isNull(modelosApelidos.empresaId), eq(modelosApelidos.empresaId, empresaId))),
        executor
          .select({ id: conectores.id, nome: conectores.nome, codigo: conectores.codigo })
          .from(conectores),
      ]);

    const refs: Referencias = {
      categorias: new Map(),
      tipos: new Map(),
      cores: new Map(listaCores.map((c) => [normalizarChave(c.nome), c.id])),
      aparelhos: new Map(),
      produtos: new Map(),
      combinacoes: new Map(),
      porSku: new Map(),
      porCodigo: new Map(),
    };
    for (const c of listaCategorias) {
      const chave = normalizarChave(c.nome);
      if (c.paiId) refs.tipos.set(`${c.paiId}|${chave}`, c.id);
      else refs.categorias.set(chave, { id: c.id, nome: c.nome, ativo: c.ativo });
    }
    // Cada aparelho é achado pelo nome, por marca + nome e pelos apelidos, com e sem espaços.
    const aparelho = (texto: string, alvo: CompatibilidadeEntrada) => {
      for (const chave of new Set([normalizarChave(texto), chaveCompacta(texto)])) {
        const lista = refs.aparelhos.get(chave) ?? [];
        if (!lista.some((a) => alvoDe(a) === alvoDe(alvo))) lista.push(alvo);
        refs.aparelhos.set(chave, lista);
      }
    };
    for (const m of listaModelos) {
      aparelho(m.nome, { modeloAparelhoId: m.id });
      aparelho(`${m.marca} ${m.nome}`, { modeloAparelhoId: m.id });
    }
    for (const a of listaApelidos) aparelho(a.apelido, { modeloAparelhoId: a.modeloId });
    for (const c of listaConectores) {
      aparelho(c.nome, { conectorId: c.id });
      aparelho(c.codigo, { conectorId: c.id });
    }

    const [listaProdutos, listaSkus, listaCodigos] = await Promise.all([
      nomes.size === 0
        ? []
        : executor
            .select({
              id: produtos.id,
              nome: produtos.nome,
              categoriaId: produtos.categoriaId,
            })
            .from(produtos)
            .where(and(eq(produtos.empresaId, empresaId), inArray(produtos.nomeChave, [...nomes]))),
      skus.size === 0
        ? []
        : executor
            .select({ id: variacoes.id, sku: variacoes.sku, produto: produtos.nome })
            .from(variacoes)
            .innerJoin(produtos, eq(produtos.id, variacoes.produtoId))
            .where(and(eq(variacoes.empresaId, empresaId), inArray(variacoes.sku, [...skus]))),
      codigos.size === 0
        ? []
        : executor
            .select({
              codigo: codigosBarras.codigo,
              id: variacoes.id,
              sku: variacoes.sku,
              produto: produtos.nome,
            })
            .from(codigosBarras)
            .innerJoin(variacoes, eq(variacoes.id, codigosBarras.variacaoId))
            .innerJoin(produtos, eq(produtos.id, variacoes.produtoId))
            .where(
              and(
                eq(codigosBarras.empresaId, empresaId),
                inArray(codigosBarras.codigo, [...codigos]),
              ),
            ),
    ]);
    for (const p of listaProdutos) {
      const chave = `${p.categoriaId}|${normalizarChave(p.nome)}`;
      refs.produtos.set(chave, [...(refs.produtos.get(chave) ?? []), { id: p.id, nome: p.nome }]);
    }
    for (const v of listaSkus) refs.porSku.set(v.sku, v);
    for (const c of listaCodigos) {
      refs.porCodigo.set(c.codigo, [...(refs.porCodigo.get(c.codigo) ?? []), c]);
    }

    if (listaProdutos.length > 0) {
      const ativas = await executor
        .select({
          id: variacoes.id,
          sku: variacoes.sku,
          produtoId: variacoes.produtoId,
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
            inArray(
              variacoes.produtoId,
              listaProdutos.map((p) => p.id),
            ),
            eq(variacoes.ativo, true),
          ),
        );
      for (const v of ativas) {
        const mapa = refs.combinacoes.get(v.produtoId) ?? new Map();
        mapa.set(chaveCombinacao(v, v.alvos), { id: v.id, sku: v.sku });
        refs.combinacoes.set(v.produtoId, mapa);
      }
    }
    return refs;
  }
}
