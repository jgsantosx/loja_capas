import { z } from 'zod';
import { QUANTIDADE_MAXIMA } from './estoque.js';
import { lerPreco, PRECO_MAXIMO } from './precos.js';

/**
 * Importação de planilha (carga inicial — decisão 9). A interface lê o arquivo (Excel/CSV), o
 * usuário diz qual coluna é o quê, e as linhas vão em JSON: primeiro para simular (nada é
 * gravado), depois para importar. Produtos e variações que não existem são cadastrados; a
 * quantidade vira o saldo da loja por meio de um inventário (reimportar não duplica estoque).
 */

export const IMPORTACAO_MAXIMO_LINHAS = 5000;

export const CAMPOS_IMPORTACAO = [
  'produto',
  'categoria',
  'tipo',
  'modelos',
  'cor',
  'complemento',
  'sku',
  'codigoBarras',
  'precoVenda',
  'custo',
  'quantidade',
] as const;
export type CampoImportacao = (typeof CAMPOS_IMPORTACAO)[number];

export const DESCRICAO_CAMPOS_IMPORTACAO: Record<
  CampoImportacao,
  { rotulo: string; dica: string; sinonimos: string[] }
> = {
  produto: {
    rotulo: 'Produto',
    dica: 'Nome do produto, sem cor nem aparelho: "Capinha Anti Impacto"',
    sinonimos: ['produto', 'nome', 'descricao', 'descrição', 'item', 'mercadoria'],
  },
  categoria: {
    rotulo: 'Categoria',
    dica: 'Precisa estar cadastrada: Capinhas, Películas, Carregadores…',
    sinonimos: ['categoria', 'grupo', 'departamento', 'secao', 'seção'],
  },
  tipo: {
    rotulo: 'Tipo',
    dica: 'Tipo dentro da categoria: Anti Impacto, Vidro 3D…',
    sinonimos: ['tipo', 'subcategoria', 'subgrupo', 'linha'],
  },
  modelos: {
    rotulo: 'Aparelhos',
    dica: 'Modelos compatíveis, separados por vírgula ou ";": "iPhone 13, iPhone 14"',
    sinonimos: ['aparelho', 'aparelhos', 'modelo', 'modelos', 'compatibilidade', 'celular'],
  },
  cor: {
    rotulo: 'Cor',
    dica: 'Precisa estar cadastrada',
    sinonimos: ['cor', 'cores'],
  },
  complemento: {
    rotulo: 'Complemento',
    dica: 'Detalhe que diferencia o item: "1 metro", "20W"',
    sinonimos: ['complemento', 'variacao', 'variação', 'tamanho', 'detalhe'],
  },
  sku: {
    rotulo: 'SKU / código interno',
    dica: 'Vazio: o sistema cria. Se já existir, a linha só atualiza o estoque',
    sinonimos: ['sku', 'codigo', 'código', 'cod', 'referencia', 'referência', 'ref'],
  },
  codigoBarras: {
    rotulo: 'Código de barras',
    dica: 'EAN da embalagem',
    sinonimos: ['codigo de barras', 'código de barras', 'ean', 'gtin', 'cod barras', 'barras'],
  },
  precoVenda: {
    rotulo: 'Preço de venda',
    dica: 'Obrigatório para itens novos: 49,90',
    sinonimos: [
      'preco',
      'preço',
      'preco venda',
      'preço venda',
      'preco de venda',
      'preço de venda',
      'valor',
      'venda',
    ],
  },
  custo: {
    rotulo: 'Custo',
    dica: 'Custo de uma unidade; vira o custo médio inicial',
    sinonimos: [
      'custo',
      'preco custo',
      'preço custo',
      'preco de custo',
      'preço de custo',
      'compra',
    ],
  },
  quantidade: {
    rotulo: 'Quantidade em estoque',
    dica: 'Vira o saldo da loja. Vazio: o estoque não muda',
    sinonimos: ['quantidade', 'qtd', 'qtde', 'estoque', 'saldo', 'qt'],
  },
};

/** Célula de texto: número vira texto; vazio vira `undefined`. */
const celulaTexto = z
  .union([z.string().max(500), z.number()])
  .nullish()
  .transform((v) => (v == null ? undefined : String(v).trim() || undefined));

/** Célula numérica: número fica número (veio de célula numérica do Excel); texto é lido depois. */
const celulaValor = z
  .union([z.string().max(60), z.number()])
  .nullish()
  .transform((v) => (v == null ? undefined : typeof v === 'string' ? v.trim() || undefined : v));

export const linhaImportacaoSchema = z
  .object({
    /** Número da linha na planilha, para as mensagens. */
    linha: z.number().int().min(1),
    produto: celulaTexto,
    categoria: celulaTexto,
    tipo: celulaTexto,
    modelos: celulaTexto,
    cor: celulaTexto,
    complemento: celulaTexto,
    sku: celulaTexto,
    codigoBarras: celulaTexto,
    precoVenda: celulaValor,
    custo: celulaValor,
    quantidade: celulaValor,
  })
  .strict();
export type LinhaImportacao = z.input<typeof linhaImportacaoSchema>;

export const importacaoSchema = z
  .object({
    /** Nome do arquivo, só para a descrição do inventário. */
    arquivo: z.string().trim().max(120).optional(),
    linhas: z
      .array(linhaImportacaoSchema)
      .min(1, 'A planilha não tem linhas')
      .max(IMPORTACAO_MAXIMO_LINHAS, `No máximo ${IMPORTACAO_MAXIMO_LINHAS} linhas por vez`),
  })
  .strict();
export type Importacao = z.infer<typeof importacaoSchema>;

/** Valor em dinheiro de uma célula → centavos. Célula numérica do Excel vem em reais (49.9). */
export function lerValorPlanilha(v: string | number): number | null {
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return null;
    const centavos = Math.round(v * 100);
    return centavos <= PRECO_MAXIMO ? centavos : null;
  }
  return lerPreco(v);
}

/** Quantidade de uma célula: inteiro de 0 a 100.000 ("12", 12 ou 12.0). */
export function lerQuantidadePlanilha(v: string | number): number | null {
  const n = typeof v === 'number' ? v : /^\d+([.,]0+)?$/.test(v) ? Number.parseInt(v, 10) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= QUANTIDADE_MAXIMA ? n : null;
}

/** "iPhone 13, iPhone 14; Galaxy A15" → nomes separados. " / " também separa. */
export function separarAparelhos(texto: string): string[] {
  return texto
    .split(/[;,|\n]|\s\/\s/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export const SITUACOES_LINHA_IMPORTACAO = [
  /** Cria um produto novo (com esta e outras linhas como variações). */
  'PRODUTO_NOVO',
  /** Cria uma variação num produto que já existe. */
  'VARIACAO_NOVA',
  /** O item já existe: só a quantidade (se houver) é aplicada. */
  'EXISTENTE',
  'ERRO',
] as const;
export type SituacaoLinhaImportacao = (typeof SITUACOES_LINHA_IMPORTACAO)[number];

export interface LinhaImportadaDto {
  linha: number;
  situacao: SituacaoLinhaImportacao;
  produto: string | null;
  /** SKU do item (o que existe, ou o que será criado). */
  sku: string | null;
  variacaoId: string | null;
  /** Saldo na loja antes e depois; `null` quando a linha não traz quantidade. */
  estoqueAtual: number | null;
  estoqueNovo: number | null;
  erros: string[];
}

export interface ResultadoImportacaoDto {
  /** `false` na simulação (e quando há erros): nada foi gravado. */
  aplicada: boolean;
  resumo: {
    linhas: number;
    produtosNovos: number;
    variacoesNovas: number;
    existentes: number;
    comErro: number;
    /** Itens cujo saldo muda. */
    saldosAlterados: number;
  };
  linhas: LinhaImportadaDto[];
  /** Inventário que registrou os saldos (só quando aplicada e houve quantidade). */
  inventario: { id: string; numero: number } | null;
}
