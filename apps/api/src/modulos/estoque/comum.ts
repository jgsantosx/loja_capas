import type { UsuarioRefDto, VariacaoRefDto } from '@loja/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Contexto } from '../../comum/contexto.js';
import { ErroRegraNegocio } from '../../comum/erros.js';
import type { Executor } from '../../db/banco.js';
import {
  cores,
  produtos,
  sequenciasDocumentos,
  usuarios,
  variacoes,
} from '../../db/schema/index.js';

/** Toda operação de estoque acontece na loja ativa da sessão. */
export function exigirLoja(ctx: Contexto): string {
  if (!ctx.lojaId) {
    throw new ErroRegraNegocio(
      'LOJA_NAO_SELECIONADA',
      'Escolha a loja em que você está trabalhando antes de movimentar o estoque.',
    );
  }
  return ctx.lojaId;
}

/** Custos (médio, unitário) só aparecem para quem movimenta estoque (gerente/admin). */
export const podeVerCusto = (ctx: Contexto) => ctx.permissoes.has('estoque.movimentar');

export type TipoSequencia = 'ENTRADA' | 'SAIDA' | 'INVENTARIO' | 'VENDA' | 'DEVOLUCAO';

/** Próximo número do documento na loja (1, 2, 3…). A linha do contador serializa os pedidos. */
export async function proximoNumero(
  tx: Executor,
  lojaId: string,
  tipo: TipoSequencia,
): Promise<number> {
  const [linha] = await tx
    .insert(sequenciasDocumentos)
    .values({ lojaId, tipo, ultimo: 1 })
    .onConflictDoUpdate({
      target: [sequenciasDocumentos.lojaId, sequenciasDocumentos.tipo],
      set: { ultimo: sql`${sequenciasDocumentos.ultimo} + 1` },
    })
    .returning({ ultimo: sequenciasDocumentos.ultimo });
  return linha!.ultimo;
}

/** "iPhone 13, iPhone 14, iPhone 15 +2" */
export function resumoAparelhos(nomes: string[]): string | null {
  if (nomes.length === 0) return null;
  const extras = nomes.length - 3;
  return extras > 0 ? `${nomes.slice(0, 3).join(', ')} +${extras}` : nomes.join(', ');
}

/** Descrição curta dos SKUs para listas de itens ("Capinha Anti Impacto · Preto · iPhone 13"). */
export async function refsVariacoes(
  executor: Executor,
  empresaId: string,
  ids: string[],
): Promise<Map<string, VariacaoRefDto>> {
  if (ids.length === 0) return new Map();
  const linhas = await executor
    .select({
      id: variacoes.id,
      sku: variacoes.sku,
      produtoId: produtos.id,
      produto: produtos.nome,
      cor: cores.nome,
      complemento: variacoes.complemento,
      aparelhos: sql<string[]>`coalesce((
        select array_agg(coalesce(mo.nome, cn.nome || ' (conector)') order by mo.nome nulls last, cn.nome)
        from compatibilidades cp
        left join modelos_aparelho mo on mo.id = cp.modelo_aparelho_id
        left join conectores cn on cn.id = cp.conector_id
        where cp.variacao_id = ${variacoes.id}), '{}')`,
    })
    .from(variacoes)
    .innerJoin(produtos, eq(produtos.id, variacoes.produtoId))
    .leftJoin(cores, eq(cores.id, variacoes.corId))
    .where(and(eq(variacoes.empresaId, empresaId), inArray(variacoes.id, [...new Set(ids)])));
  return new Map(
    linhas.map((l) => [
      l.id,
      {
        id: l.id,
        sku: l.sku,
        produtoId: l.produtoId,
        descricao: [l.produto, l.cor, l.complemento, resumoAparelhos(l.aparelhos)]
          .filter(Boolean)
          .join(' · '),
      },
    ]),
  );
}

export interface VariacaoValidada {
  id: string;
  sku: string;
  ativa: boolean;
}

/**
 * Confere se os SKUs existem na empresa. Com `exigirAtivas`, recusa SKU ou produto inativo
 * (não se compra o que saiu de linha; vender, baixar e contar continuam possíveis).
 */
export async function validarVariacoes(
  executor: Executor,
  empresaId: string,
  ids: string[],
  exigirAtivas: boolean,
): Promise<Map<string, VariacaoValidada>> {
  const unicos = [...new Set(ids)];
  const linhas = await executor
    .select({
      id: variacoes.id,
      sku: variacoes.sku,
      ativa: sql<boolean>`${variacoes.ativo} and ${produtos.ativo}`,
    })
    .from(variacoes)
    .innerJoin(produtos, eq(produtos.id, variacoes.produtoId))
    .where(and(eq(variacoes.empresaId, empresaId), inArray(variacoes.id, unicos)));
  const mapa = new Map(linhas.map((l) => [l.id, l]));
  const faltando = unicos.filter((id) => !mapa.has(id));
  if (faltando.length > 0) {
    throw new ErroRegraNegocio(
      'VARIACAO_INVALIDA',
      faltando.length === 1
        ? 'Um dos itens não existe no catálogo.'
        : `${faltando.length} itens não existem no catálogo.`,
      { variacaoIds: faltando },
    );
  }
  if (exigirAtivas) {
    const inativas = linhas.filter((l) => !l.ativa).map((l) => l.sku);
    if (inativas.length > 0) {
      throw new ErroRegraNegocio(
        'VARIACAO_INATIVA',
        `Item inativo no catálogo: ${inativas.join(', ')}. Reative antes de dar entrada.`,
        { skus: inativas },
      );
    }
  }
  return mapa;
}

/** Nomes dos usuários citados nos documentos. */
export async function nomesUsuarios(
  executor: Executor,
  ids: (string | null)[],
): Promise<Map<string, UsuarioRefDto>> {
  const unicos = [...new Set(ids.filter((i): i is string => i !== null))];
  if (unicos.length === 0) return new Map();
  const linhas = await executor
    .select({ id: usuarios.id, nome: usuarios.nome })
    .from(usuarios)
    .where(inArray(usuarios.id, unicos));
  return new Map(linhas.map((l) => [l.id, l]));
}
