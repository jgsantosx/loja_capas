/**
 * Perfis de acesso e matriz de permissões (docs/arquitetura.md, seção 6).
 * Toda verificação de acesso no servidor passa por aqui; a interface usa a mesma matriz
 * para esconder ações que o usuário não pode executar.
 */

export const PAPEIS = ['ADMIN', 'GERENTE', 'VENDEDOR'] as const;
export type Papel = (typeof PAPEIS)[number];

export const ROTULOS_PAPEL: Record<Papel, string> = {
  ADMIN: 'Administrador',
  GERENTE: 'Gerente',
  VENDEDOR: 'Vendedor',
};

const TODOS: readonly Papel[] = PAPEIS;
const GESTAO: readonly Papel[] = ['ADMIN', 'GERENTE'];
const SO_ADMIN: readonly Papel[] = ['ADMIN'];

export const MATRIZ_PERMISSOES = {
  'usuarios.gerenciar': SO_ADMIN,
  'lojas.gerenciar': SO_ADMIN,
  'empresa.configurar': SO_ADMIN,
  'auditoria.consultar': GESTAO,
  'cadastros.gerenciar': GESTAO,
  'catalogo.consultar': TODOS,
  'estoque.consultar': TODOS,
  'estoque.movimentar': GESTAO,
  'estoque.autorizar_negativo': GESTAO,
  'vendas.registrar': TODOS,
  'vendas.cancelar': GESTAO,
  /** Sem esta permissão, o desconto é limitado por `descontoMaximoVendedorPct`. */
  'vendas.desconto_sem_limite': GESTAO,
  /** Devolver dinheiro ao cliente numa devolução (sem ela, só vale-troca). */
  'vendas.reembolsar': GESTAO,
  'relatorios.consultar': GESTAO,
  /** Imprimir etiquetas (os modelos de etiqueta são de `cadastros.gerenciar`). */
  'etiquetas.imprimir': TODOS,
} as const satisfies Record<string, readonly Papel[]>;

export type Permissao = keyof typeof MATRIZ_PERMISSOES;

export const PERMISSOES = Object.keys(MATRIZ_PERMISSOES) as Permissao[];

export function temPermissao(papel: Papel, permissao: Permissao): boolean {
  return (MATRIZ_PERMISSOES[permissao] as readonly Papel[]).includes(papel);
}

export function permissoesDoPapel(papel: Papel): Permissao[] {
  return PERMISSOES.filter((p) => temPermissao(papel, p));
}
