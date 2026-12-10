import { normalizarChave } from './texto.js';

/*
 * Sugestão de SKU e geração de grade. Funções puras, usadas pelo servidor (que garante a
 * unicidade) e pela interface (para mostrar a prévia).
 *
 * Formato sugerido: PRODUTO-APARELHO-COR-COMPLEMENTO, ex.: CAI-IP15PM-PRT, P3D-GAS24U,
 * CUC-USBC-BRN-1M. Sempre editável.
 */

export const SKU_TAMANHO_MAXIMO = 40;
export const SKU_REGEX = /^[A-Z0-9][A-Z0-9._/-]{0,39}$/;

const PALAVRAS_IGNORADAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'para', 'com']);

/** Letras e dígitos, em maiúsculas e sem acento. */
function alfanumerico(texto: string): string {
  return normalizarChave(texto)
    .replace(/[^a-z0-9]/g, '')
    .toUpperCase();
}

function palavras(texto: string): string[] {
  return normalizarChave(texto)
    .replace(/\+/g, ' plus ')
    .split(/[\s/-]+/)
    .filter((p) => p !== '' && !PALAVRAS_IGNORADAS.has(p));
}

/**
 * Sigla do produto: iniciais das palavras; palavras com número entram inteiras.
 * "Capinha Anti Impacto" → CAI · "Película 3D" → P3D · "Carregador" → CAR.
 */
export function siglaProduto(nome: string): string {
  const ps = palavras(nome);
  if (ps.length === 1) return alfanumerico(ps[0]!).slice(0, 3);
  return ps
    .map((p) => (/\d/.test(p) ? alfanumerico(p) : alfanumerico(p).charAt(0)))
    .join('')
    .slice(0, 8);
}

/**
 * Sigla do modelo: a primeira palavra sem número vira 2 letras; as demais, a inicial;
 * palavras com número entram inteiras. "iPhone 15 Pro Max" → IP15PM · "Galaxy S24 Ultra" → GAS24U
 * · "Redmi Note 13 Pro+" → REN13PP.
 */
export function siglaModelo(nome: string): string {
  return palavras(nome)
    .map((p, i) => {
      if (p === 'plus') return 'P';
      const a = alfanumerico(p);
      if (/\d/.test(a)) return a;
      return i === 0 ? a.slice(0, 2) : a.charAt(0);
    })
    .join('')
    .slice(0, 10);
}

/**
 * Sigla da cor: primeira letra + consoantes seguintes (3 letras); demais palavras pela inicial.
 * Preto → PRT · Branco → BRN · Rosa → ROS · Azul Marinho → AZLM.
 */
export function siglaCor(nome: string): string {
  const [primeira = '', ...resto] = palavras(nome).map(alfanumerico);
  const consoantes = primeira.charAt(0) + primeira.slice(1).replace(/[AEIOU]/g, '');
  const base = consoantes.length >= 3 ? consoantes.slice(0, 3) : primeira.slice(0, 3);
  return (base + resto.map((p) => p.charAt(0)).join('')).slice(0, 5);
}

export interface PartesSku {
  produto: string;
  /** Modelos compatíveis (nomes). Com mais de um, entra só o primeiro. */
  modelos?: string[];
  conector?: string | null;
  cor?: string | null;
  complemento?: string | null;
}

export function sugerirSku(partes: PartesSku): string {
  const aparelho = partes.modelos?.length
    ? siglaModelo(partes.modelos[0]!)
    : partes.conector
      ? alfanumerico(partes.conector).slice(0, 6)
      : '';
  const sku = [
    siglaProduto(partes.produto),
    aparelho,
    partes.cor ? siglaCor(partes.cor) : '',
    partes.complemento ? alfanumerico(partes.complemento).slice(0, 6) : '',
  ]
    .filter((p) => p !== '')
    .join('-');
  return (sku || 'SKU').slice(0, SKU_TAMANHO_MAXIMO);
}

/** Acrescenta -2, -3… até não colidir com `existentes` (comparação em maiúsculas). */
export function skuLivre(base: string, existentes: ReadonlySet<string>): string {
  if (!existentes.has(base)) return base;
  for (let n = 2; ; n++) {
    const sufixo = `-${n}`;
    const candidato = base.slice(0, SKU_TAMANHO_MAXIMO - sufixo.length) + sufixo;
    if (!existentes.has(candidato)) return candidato;
  }
}

/**
 * Grade: combina cada grupo de compatibilidade com cada cor.
 * Cada grupo vira um SKU (um grupo pode ter vários modelos: "iPhone 13 e 14" no mesmo SKU).
 * Sem grupos, gera variações só por cor; sem cores, só por compatibilidade.
 */
export function gerarGrade<C, K>(
  grupos: C[][],
  cores: K[],
): { compatibilidades: C[]; cor: K | null }[] {
  const gs = grupos.length > 0 ? grupos : [[]];
  const cs: (K | null)[] = cores.length > 0 ? cores : [null];
  return gs.flatMap((compatibilidades) => cs.map((cor) => ({ compatibilidades, cor })));
}

/* ── Código de barras ───────────────────────────────────────────────────── */

/** Dígito verificador GTIN (EAN-8/12/13/14) para os dígitos sem o verificador. */
export function digitoVerificadorGtin(corpo: string): number {
  let soma = 0;
  for (let i = 0; i < corpo.length; i++) {
    const digito = Number(corpo[corpo.length - 1 - i]);
    soma += digito * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (soma % 10)) % 10;
}

/**
 * Código interno da loja em EAN-13, faixa "2" (reservada para uso interno, nunca colide com
 * código de fabricante): "20" + sequência de 10 dígitos + verificador.
 */
export function codigoInterno(sequencia: number | bigint): string {
  const corpo = `20${String(sequencia).padStart(10, '0')}`;
  if (corpo.length !== 12) throw new Error('Sequência de código interno esgotada');
  return corpo + digitoVerificadorGtin(corpo);
}
