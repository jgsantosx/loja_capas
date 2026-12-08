/** Chaves que nunca vão para a auditoria. */
const SENSIVEIS = /senha|token|hash|secret/i;

/** Remove chaves sensíveis e converte datas para texto (recursivo). */
export function sanitizar(valor: unknown): unknown {
  if (valor instanceof Date) return valor.toISOString();
  if (Array.isArray(valor)) return valor.map(sanitizar);
  if (valor && typeof valor === 'object') {
    const saida: Record<string, unknown> = {};
    for (const [chave, v] of Object.entries(valor)) {
      if (SENSIVEIS.test(chave)) continue;
      saida[chave] = sanitizar(v);
    }
    return saida;
  }
  return valor;
}

/**
 * Compara dois estados e devolve apenas os campos que mudaram.
 * Retorna `null` se nada mudou (nesse caso, não se registra auditoria).
 */
export function diferencas(
  antes: Record<string, unknown>,
  depois: Record<string, unknown>,
): { antes: Record<string, unknown>; depois: Record<string, unknown> } | null {
  const a = sanitizar(antes) as Record<string, unknown>;
  const d = sanitizar(depois) as Record<string, unknown>;
  const resultadoAntes: Record<string, unknown> = {};
  const resultadoDepois: Record<string, unknown> = {};
  for (const chave of new Set([...Object.keys(a), ...Object.keys(d)])) {
    if (chave === 'atualizadoEm') continue;
    if (JSON.stringify(a[chave]) !== JSON.stringify(d[chave])) {
      resultadoAntes[chave] = a[chave] ?? null;
      resultadoDepois[chave] = d[chave] ?? null;
    }
  }
  return Object.keys(resultadoDepois).length > 0
    ? { antes: resultadoAntes, depois: resultadoDepois }
    : null;
}
