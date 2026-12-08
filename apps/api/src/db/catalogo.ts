import { normalizarChave } from '@loja/shared';
import { and, eq, isNull, notInArray } from 'drizzle-orm';
import type { Executor } from './banco.js';
import { CATALOGO_APARELHOS, CONECTORES } from './dados/catalogo-aparelhos.js';
import { conectores, marcasAparelho, modelosAparelho, modelosApelidos } from './schema/index.js';

/** "iPhone SE (2ª geração)" → "iphone-se-2a-geracao" */
export function codigoDeNome(nome: string): string {
  return normalizarChave(nome)
    .replace(/[^a-z0-9+]+/g, '-')
    .replace(/\+/g, '-plus')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Sincroniza o catálogo padrão de aparelhos (src/db/dados/catalogo-aparelhos.ts) com o banco.
 * Idempotente; roda dentro da transação recebida.
 */
export async function sincronizarCatalogoAparelhos(tx: Executor): Promise<void> {
  conferirCodigosUnicos();
  for (const c of CONECTORES) {
    await tx
      .insert(conectores)
      .values(c)
      .onConflictDoUpdate({ target: conectores.codigo, set: { nome: c.nome } });
  }
  const idConector = new Map(
    (await tx.select().from(conectores)).map((c) => [c.codigo, c.id] as const),
  );

  const codigosMarcas: string[] = [];
  const codigosModelos: string[] = [];

  for (const marca of CATALOGO_APARELHOS) {
    codigosMarcas.push(marca.codigo);
    const [linhaMarca] = await tx
      .insert(marcasAparelho)
      .values({ codigo: marca.codigo, nome: marca.nome })
      .onConflictDoUpdate({
        target: marcasAparelho.codigo,
        set: { nome: marca.nome, ativo: true },
      })
      .returning({ id: marcasAparelho.id });

    for (const modelo of marca.modelos) {
      const codigo = codigoDoModelo(marca, modelo);
      codigosModelos.push(codigo);
      const valores = {
        marcaAparelhoId: linhaMarca!.id,
        conectorId: idConector.get(modelo.conector) ?? null,
        nome: modelo.nome,
        ano: modelo.ano ?? null,
        ativo: true,
      };
      const [linhaModelo] = await tx
        .insert(modelosAparelho)
        .values({ codigo, ...valores })
        .onConflictDoUpdate({ target: modelosAparelho.codigo, set: valores })
        .returning({ id: modelosAparelho.id });

      // Apelidos padrão: o que está no arquivo substitui o que está no banco.
      await tx
        .delete(modelosApelidos)
        .where(
          and(eq(modelosApelidos.modeloId, linhaModelo!.id), isNull(modelosApelidos.empresaId)),
        );
      if (modelo.apelidos?.length) {
        await tx
          .insert(modelosApelidos)
          .values(modelo.apelidos.map((apelido) => ({ modeloId: linhaModelo!.id, apelido })));
      }
    }
  }

  // Retirados do arquivo: inativa (podem ter produtos vinculados).
  await tx
    .update(modelosAparelho)
    .set({ ativo: false })
    .where(
      and(isNull(modelosAparelho.empresaId), notInArray(modelosAparelho.codigo, codigosModelos)),
    );
  await tx
    .update(marcasAparelho)
    .set({ ativo: false })
    .where(and(isNull(marcasAparelho.empresaId), notInArray(marcasAparelho.codigo, codigosMarcas)));
}

function codigoDoModelo(marca: { codigo: string }, modelo: { nome: string; codigo?: string }) {
  return modelo.codigo ?? `${marca.codigo}-${codigoDeNome(modelo.nome)}`;
}

/** Um código repetido faria um modelo sobrescrever outro na sincronização. */
export function conferirCodigosUnicos(): void {
  const vistos = new Set<string>();
  for (const marca of CATALOGO_APARELHOS) {
    for (const modelo of marca.modelos) {
      const codigo = codigoDoModelo(marca, modelo);
      if (vistos.has(codigo))
        throw new Error(`Catálogo de aparelhos: código repetido "${codigo}".`);
      vistos.add(codigo);
    }
  }
}
