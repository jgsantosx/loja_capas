import {
  type CodigoBarrasDto,
  type CompatibilidadeDto,
  type FiltroCatalogo,
  type ItemCatalogoDto,
  normalizarChave,
  type VariacaoDto,
} from '@loja/shared';
import { and, eq, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { contem } from '../../comum/busca.js';
import type { Executor } from '../../db/banco.js';
import type { Contexto } from '../../comum/contexto.js';
import {
  categorias,
  cores,
  estoques,
  marcas,
  materiais,
  produtos,
  variacoes,
} from '../../db/schema/index.js';
import { custoDoBanco, custoParaNumero } from '../estoque/custo.js';

/*
 * Consultas compartilhadas entre produtos e busca de catálogo.
 * `cat` e `tp` são a categoria e o tipo do produto (a mesma tabela, duas vezes).
 */
export const cat = alias(categorias, 'cat');
export const tp = alias(categorias, 'tp');

/**
 * Referência explícita a `variacoes.id` para subconsultas correlacionadas. Em consultas de uma
 * tabela só, o Drizzle escreve a coluna sem o nome da tabela (`"id"`), e dentro da subconsulta
 * ela seria resolvida na tabela errada.
 */
export const VARIACAO_ID = sql.raw('"variacoes"."id"');

/** Lista de compatibilidades da variação, já com nomes, ordenada por marca e modelo. */
const compatibilidadesJson = sql<CompatibilidadeDto[]>`coalesce((
  select json_agg(json_build_object(
      'tipo', case when cp.modelo_aparelho_id is null then 'CONECTOR' else 'MODELO' end,
      'modelo', case when mo.id is null then null else json_build_object('id', mo.id, 'nome', mo.nome) end,
      'marca', case when ma.id is null then null else json_build_object('id', ma.id, 'nome', ma.nome) end,
      'conector', case when cn.id is null then null else json_build_object('id', cn.id, 'nome', cn.nome) end
    ) order by ma.nome nulls first, mo.nome, cn.nome)
  from compatibilidades cp
  left join modelos_aparelho mo on mo.id = cp.modelo_aparelho_id
  left join marcas_aparelho ma on ma.id = mo.marca_aparelho_id
  left join conectores cn on cn.id = cp.conector_id
  where cp.variacao_id = ${VARIACAO_ID}
), '[]'::json)`;

const codigosJson = sql<CodigoBarrasDto[]>`coalesce((
  select json_agg(json_build_object('id', cb.id, 'codigo', cb.codigo, 'tipo', cb.tipo)
    order by cb.tipo, cb.codigo)
  from codigos_barras cb where cb.variacao_id = ${VARIACAO_ID}
), '[]'::json)`;

/** Junta o saldo da loja ativa; sem loja escolhida, não junta nada. */
export const juncaoEstoque = (lojaId: string | null) =>
  and(eq(estoques.variacaoId, variacoes.id), lojaId ? eq(estoques.lojaId, lojaId) : sql`false`)!;

/** O que a resposta mostra do estoque: saldo com loja escolhida; custo só para gerente/admin. */
export interface OpcoesEstoque {
  comLoja: boolean;
  verCusto: boolean;
}

export const opcoesEstoque = (ctx: Contexto): OpcoesEstoque => ({
  comLoja: ctx.lojaId !== null,
  verCusto: ctx.permissoes.has('estoque.movimentar'),
});

/**
 * Variações com os dados do produto e o saldo na loja (uma linha por SKU).
 * Completar com `.where(...)`.
 */
export function consultaItens(executor: Executor, lojaId: string | null) {
  return executor
    .select({
      id: variacoes.id,
      sku: variacoes.sku,
      complemento: variacoes.complemento,
      precoProprio: variacoes.precoVenda,
      precoVenda: sql<number>`coalesce(${variacoes.precoVenda}, ${produtos.precoVenda})`,
      ativo: variacoes.ativo,
      corId: cores.id,
      corNome: cores.nome,
      corHex: cores.hex,
      compatibilidades: compatibilidadesJson,
      codigosBarras: codigosJson,
      produtoId: produtos.id,
      produtoNome: produtos.nome,
      produtoAtivo: produtos.ativo,
      categoriaId: cat.id,
      categoriaNome: cat.nome,
      tipoId: tp.id,
      tipoNome: tp.nome,
      marcaId: marcas.id,
      marcaNome: marcas.nome,
      materialId: materiais.id,
      materialNome: materiais.nome,
      estoqueQuantidade: estoques.quantidade,
      estoqueMinimo: estoques.minimo,
      estoqueMaximo: estoques.maximo,
      estoqueCusto: estoques.custoMedio,
      estoqueLocal: estoques.localizacao,
    })
    .from(variacoes)
    .innerJoin(produtos, eq(produtos.id, variacoes.produtoId))
    .innerJoin(cat, eq(cat.id, produtos.categoriaId))
    .leftJoin(tp, eq(tp.id, produtos.tipoId))
    .leftJoin(marcas, eq(marcas.id, produtos.marcaId))
    .leftJoin(materiais, eq(materiais.id, produtos.materialId))
    .leftJoin(cores, eq(cores.id, variacoes.corId))
    .leftJoin(estoques, juncaoEstoque(lojaId))
    .$dynamic();
}

type LinhaItem = Awaited<ReturnType<ReturnType<typeof consultaItens>['execute']>>[number];

const ref = (id: string | null, nome: string | null) => (id ? { id, nome: nome! } : null);

export function paraVariacaoDto(l: LinhaItem, opcoes: OpcoesEstoque): VariacaoDto {
  return {
    id: l.id,
    sku: l.sku,
    cor: l.corId ? { id: l.corId, nome: l.corNome!, hex: l.corHex } : null,
    complemento: l.complemento,
    precoVenda: l.precoVenda,
    precoProprio: l.precoProprio,
    ativo: l.ativo,
    compatibilidades: l.compatibilidades,
    codigosBarras: l.codigosBarras,
    estoque: opcoes.comLoja
      ? {
          quantidade: l.estoqueQuantidade ?? 0,
          minimo: l.estoqueMinimo,
          maximo: l.estoqueMaximo,
          localizacao: l.estoqueLocal,
          custoMedio: opcoes.verCusto ? custoParaNumero(custoDoBanco(l.estoqueCusto ?? '0')) : null,
        }
      : null,
  };
}

export function paraItemCatalogo(l: LinhaItem, opcoes: OpcoesEstoque): ItemCatalogoDto {
  return {
    ...paraVariacaoDto(l, opcoes),
    produto: {
      id: l.produtoId,
      nome: l.produtoNome,
      categoria: { id: l.categoriaId, nome: l.categoriaNome },
      tipo: ref(l.tipoId, l.tipoNome),
      marca: ref(l.marcaId, l.marcaNome),
      material: ref(l.materialId, l.materialNome),
      ativo: l.produtoAtivo,
    },
  };
}

/* ── Busca ─────────────────────────────────────────────────────────────── */

/** Texto digitado → código de barras/SKU para comparação exata (sem espaços, maiúsculo). */
export function comoCodigo(busca: string): string | null {
  const codigo = busca.replace(/\s/g, '').toUpperCase();
  return /^[0-9A-Z][0-9A-Z._/-]{2,47}$/.test(codigo) ? codigo : null;
}

export function palavrasDaBusca(busca: string): string[] {
  return normalizarChave(busca).split(' ').filter(Boolean).slice(0, 10);
}

/** Campos do próprio SKU e do produto, num texto só (separado por espaço). */
const textoDoItem = sql`concat_ws(' ', ${produtos.nomeChave}, ${cat.nomeChave}, ${tp.nomeChave},
  ${marcas.nomeChave}, ${materiais.nomeChave}, ${cores.nomeChave}, lower(${variacoes.sku}),
  ${variacoes.complementoChave})`;

/**
 * Busca por texto, sem diferenciar acentos/maiúsculas. Cada palavra precisa aparecer no
 * produto/SKU ou em UM MESMO alvo de compatibilidade — "capinha iphone 13" não traz uma
 * capinha do iPhone 12 só porque ela também serve num Galaxy A13.
 * Alvos incluem modelos ligados pelo conector (cabo USB-C aparece para "iPhone 15") e os
 * apelidos dos modelos ("s24u"). Também acha por SKU ou código de barras exatos.
 */
export function condicaoBuscaCatalogo(busca: string, empresaId: string): SQL | undefined {
  const tokens = palavrasDaBusca(busca);
  const codigo = comoCodigo(busca);
  const alternativas: SQL[] = [];
  if (tokens.length > 0) {
    const noItem = (t: string) => sql`${textoDoItem} like ${contem(t)}`;
    const noAlvo = (t: string) => sql`(
      replace(coalesce(a.marca_chave, '') || coalesce(a.modelo_chave, ''), ' ', '') like ${contem(t)}
      or coalesce(a.conector_chave, '') like ${contem(t)}
      or exists (select 1 from modelos_apelidos ap
                 where ap.modelo_id = a.modelo_id
                   and (ap.empresa_id is null or ap.empresa_id = ${empresaId})
                   and replace(ap.apelido_chave, ' ', '') like ${contem(t)}))`;
    alternativas.push(and(...tokens.map(noItem))!);
    alternativas.push(sql`exists (
      select 1 from alvos_compatibilidade a
      where a.variacao_id = ${VARIACAO_ID}
        and (a.modelo_empresa_id is null or a.modelo_empresa_id = ${empresaId})
        and ${and(...tokens.map((t) => or(noItem(t), noAlvo(t))))})`);
  }
  if (codigo) {
    alternativas.push(sql`exists (select 1 from codigos_barras cb
      where cb.variacao_id = ${VARIACAO_ID} and cb.codigo = ${codigo})`);
  }
  return alternativas.length > 0 ? or(...alternativas) : undefined;
}

/** Condições da busca de catálogo (uma linha por SKU; consulta com o saldo da loja junto). */
export function condicoesCatalogo(empresaId: string, filtro: FiltroCatalogo): SQL[] {
  const c: SQL[] = [eq(variacoes.empresaId, empresaId)];
  if (filtro.ativo === true) c.push(and(eq(variacoes.ativo, true), eq(produtos.ativo, true))!);
  if (filtro.ativo === false) c.push(or(eq(variacoes.ativo, false), eq(produtos.ativo, false))!);
  if (filtro.categoriaId) c.push(eq(produtos.categoriaId, filtro.categoriaId));
  if (filtro.tipoId) c.push(eq(produtos.tipoId, filtro.tipoId));
  if (filtro.marcaId) c.push(eq(produtos.marcaId, filtro.marcaId));
  if (filtro.materialId) c.push(eq(produtos.materialId, filtro.materialId));
  if (filtro.corId) c.push(eq(variacoes.corId, filtro.corId));
  if (filtro.fornecedorId) {
    c.push(sql`exists (select 1 from produtos_fornecedores pf
      where pf.produto_id = ${produtos.id} and pf.fornecedor_id = ${filtro.fornecedorId})`);
  }
  if (filtro.modeloAparelhoId) {
    c.push(sql`exists (select 1 from alvos_compatibilidade a
      where a.variacao_id = ${VARIACAO_ID} and a.modelo_id = ${filtro.modeloAparelhoId})`);
  }
  if (filtro.marcaAparelhoId) {
    c.push(sql`exists (select 1 from alvos_compatibilidade a
      where a.variacao_id = ${VARIACAO_ID} and a.marca_aparelho_id = ${filtro.marcaAparelhoId}
        and (a.modelo_empresa_id is null or a.modelo_empresa_id = ${empresaId}))`);
  }
  if (filtro.conectorId) {
    c.push(sql`exists (select 1 from compatibilidades cp
      where cp.variacao_id = ${VARIACAO_ID} and cp.conector_id = ${filtro.conectorId})`);
  }
  if (filtro.busca) {
    const busca = condicaoBuscaCatalogo(filtro.busca, empresaId);
    if (busca) c.push(busca);
  }
  // Precisa da junção `juncaoEstoque` na consulta.
  const saldo = sql`coalesce(${estoques.quantidade}, 0)`;
  if (filtro.estoque === 'COM') c.push(sql`${saldo} > 0`);
  if (filtro.estoque === 'SEM') c.push(sql`${saldo} <= 0`);
  if (filtro.estoque === 'NEGATIVO') c.push(sql`${saldo} < 0`);
  if (filtro.estoque === 'BAIXO') {
    c.push(sql`${saldo} > 0 and ${estoques.minimo} > 0 and ${saldo} <= ${estoques.minimo}`);
  }
  if (filtro.estoque === 'SEM_MINIMO') c.push(sql`coalesce(${estoques.minimo}, 0) = 0`);
  return c;
}
