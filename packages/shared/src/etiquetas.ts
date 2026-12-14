import { z } from 'zod';
import { idSchema, type Pagina, paginacaoSchema } from './comum.js';
import { digitoVerificadorGtin } from './sku.js';

/*
 * Etiquetas (Fase 8). Regras ET1–ET6 de docs/arquitetura.md. Medidas em milímetros, preços em
 * centavos.
 *
 * A etiqueta é desenhada pela própria interface e impressa pelo navegador, em escala 100% e sem
 * margens: em rolo (impressora térmica, uma página por linha de etiquetas) ou em folha A4 adesiva
 * (impressora comum, uma grade por página).
 */

export const FORMATOS_ETIQUETA = ['ROLO', 'FOLHA'] as const;
export type FormatoEtiqueta = (typeof FORMATOS_ETIQUETA)[number];

export const ROTULOS_FORMATO_ETIQUETA: Record<FormatoEtiqueta, string> = {
  ROLO: 'Rolo (impressora de etiquetas)',
  FOLHA: 'Folha A4 adesiva (impressora comum)',
};

/** Resolução da impressora, em pontos por polegada: as barras usam pontos inteiros. */
export const RESOLUCOES_ETIQUETA = [203, 300, 600] as const;
export type ResolucaoEtiqueta = (typeof RESOLUCOES_ETIQUETA)[number];

export const CAMPOS_ETIQUETA = ['nome', 'detalhe', 'preco', 'codigoBarras', 'sku'] as const;
export type CampoEtiqueta = (typeof CAMPOS_ETIQUETA)[number];

export const ROTULOS_CAMPO_ETIQUETA: Record<CampoEtiqueta, string> = {
  nome: 'Nome do produto',
  detalhe: 'Cor e aparelho',
  preco: 'Preço',
  codigoBarras: 'Código de barras',
  sku: 'SKU',
};

export const FOLHA_A4 = { larguraMm: 210, alturaMm: 297 } as const;

/** Largura máxima do papel em rolo (as térmicas imprimem até ~108 mm). */
export const LARGURA_MAXIMA_ROLO_MM = 120;

/** Limites de uma impressão. */
export const QUANTIDADE_MAXIMA_POR_ITEM = 999;
export const ITENS_MAXIMOS_IMPRESSAO = 500;
export const ETIQUETAS_MAXIMAS_IMPRESSAO = 3000;

const medida = (min: number, max: number) =>
  z
    .number()
    .min(min)
    .max(max)
    .transform((v) => Math.round(v * 10) / 10);

export const conteudoEtiquetaSchema = z
  .object({
    nome: z.boolean(),
    detalhe: z.boolean(),
    preco: z.boolean(),
    codigoBarras: z.boolean(),
    sku: z.boolean(),
  })
  .refine((c) => Object.values(c).some(Boolean), 'Escolha ao menos uma informação.');
export type ConteudoEtiqueta = z.infer<typeof conteudoEtiquetaSchema>;

const camposModelo = z.object({
  nome: z.string().trim().min(2).max(60),
  formato: z.enum(FORMATOS_ETIQUETA),
  larguraMm: medida(15, 120),
  alturaMm: medida(10, 120),
  colunas: z.number().int().min(1).max(8),
  /** Só na folha: quantas linhas de etiquetas por página. */
  linhas: z.number().int().min(1).max(30).nullable(),
  espacoHorizontalMm: medida(0, 20),
  /** Só na folha (no rolo, o espaço entre etiquetas é da impressora). */
  espacoVerticalMm: medida(0, 20),
  /** Só na folha: do topo da página até a primeira linha. */
  margemSuperiorMm: medida(0, 60),
  /** Na folha, da borda esquerda da página; no rolo, da borda do papel até a etiqueta. */
  margemEsquerdaMm: medida(0, 60),
  dpi: z.union([z.literal(203), z.literal(300), z.literal(600)]),
  conteudo: conteudoEtiquetaSchema,
});
export type CamposModeloEtiqueta = z.infer<typeof camposModelo>;

/** Medidas de um modelo (o que a disposição das etiquetas precisa). */
export type MedidasEtiqueta = Omit<CamposModeloEtiqueta, 'nome' | 'dpi' | 'conteudo'>;

const TOLERANCIA_MM = 0.05;

/** Regras entre os campos (regra ET4): rolo sem linhas, e a grade da folha cabe no A4. */
function validarMedidas(m: MedidasEtiqueta, ctx: z.RefinementCtx) {
  if (m.formato === 'ROLO') {
    if (m.linhas !== null) {
      ctx.addIssue({ code: 'custom', path: ['linhas'], message: 'No rolo não há linhas.' });
    }
    if (m.margemSuperiorMm !== 0 || m.espacoVerticalMm !== 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['margemSuperiorMm'],
        message: 'No rolo, a margem de cima e o espaço entre linhas ficam por conta da impressora.',
      });
    }
    if (tamanhoPagina(m).larguraMm > LARGURA_MAXIMA_ROLO_MM + TOLERANCIA_MM) {
      ctx.addIssue({
        code: 'custom',
        path: ['larguraMm'],
        message: `O rolo fica mais largo que ${LARGURA_MAXIMA_ROLO_MM} mm.`,
      });
    }
    return;
  }
  if (m.linhas === null) {
    ctx.addIssue({ code: 'custom', path: ['linhas'], message: 'Informe as linhas da folha.' });
    return;
  }
  const { larguraMm, alturaMm } = areaOcupada(m);
  if (m.margemEsquerdaMm + larguraMm > FOLHA_A4.larguraMm + TOLERANCIA_MM) {
    ctx.addIssue({
      code: 'custom',
      path: ['larguraMm'],
      message: 'As colunas não cabem na largura da folha A4 (210 mm).',
    });
  }
  if (m.margemSuperiorMm + alturaMm > FOLHA_A4.alturaMm + TOLERANCIA_MM) {
    ctx.addIssue({
      code: 'custom',
      path: ['alturaMm'],
      message: 'As linhas não cabem na altura da folha A4 (297 mm).',
    });
  }
}

export const criarModeloEtiquetaSchema = camposModelo
  .extend({ padrao: z.boolean().default(false) })
  .superRefine(validarMedidas);
export type CriarModeloEtiqueta = z.infer<typeof criarModeloEtiquetaSchema>;

/** Edição: manda o modelo inteiro (as medidas dependem umas das outras). */
export const atualizarModeloEtiquetaSchema = camposModelo
  .extend({ padrao: z.boolean(), ativo: z.boolean() })
  .superRefine(validarMedidas);
export type AtualizarModeloEtiqueta = z.infer<typeof atualizarModeloEtiquetaSchema>;

export interface ModeloEtiquetaDto extends CamposModeloEtiqueta {
  id: string;
  padrao: boolean;
  ativo: boolean;
}

/* ── Disposição na página ────────────────────────────────────────────────── */

/** Largura e altura ocupadas pelas etiquetas de uma página (sem as margens). */
export function areaOcupada(m: MedidasEtiqueta): { larguraMm: number; alturaMm: number } {
  const linhas = m.formato === 'ROLO' ? 1 : (m.linhas ?? 1);
  return {
    larguraMm: m.colunas * m.larguraMm + (m.colunas - 1) * m.espacoHorizontalMm,
    alturaMm: linhas * m.alturaMm + (linhas - 1) * m.espacoVerticalMm,
  };
}

/** Tamanho da página: A4 na folha; no rolo, uma linha de etiquetas com a margem dos dois lados. */
export function tamanhoPagina(m: MedidasEtiqueta): { larguraMm: number; alturaMm: number } {
  if (m.formato === 'FOLHA') return { ...FOLHA_A4 };
  const area = areaOcupada(m);
  return { larguraMm: arredondar(area.larguraMm + 2 * m.margemEsquerdaMm), alturaMm: m.alturaMm };
}

/** Etiquetas por página. */
export function capacidadePagina(m: MedidasEtiqueta): number {
  return m.formato === 'ROLO' ? m.colunas : m.colunas * (m.linhas ?? 1);
}

/** Margens que centralizam a grade na folha A4 (ponto de partida para ajustar com a régua). */
export function margensCentralizadas(m: MedidasEtiqueta): {
  margemSuperiorMm: number;
  margemEsquerdaMm: number;
} {
  const area = areaOcupada(m);
  return {
    margemSuperiorMm: Math.max(0, arredondar((FOLHA_A4.alturaMm - area.alturaMm) / 2)),
    margemEsquerdaMm: Math.max(0, arredondar((FOLHA_A4.larguraMm - area.larguraMm) / 2)),
  };
}

export interface PosicaoEtiqueta {
  /** Página, a partir de 0. */
  pagina: number;
  xMm: number;
  yMm: number;
}

/**
 * Onde cada uma das `total` etiquetas cai. Na folha, `inicio` (a partir de 1) pula as posições
 * já usadas de uma folha aproveitada; a contagem segue por linha, da esquerda para a direita.
 */
export function posicoesEtiquetas(
  m: MedidasEtiqueta,
  total: number,
  inicio = 1,
): PosicaoEtiqueta[] {
  const capacidade = capacidadePagina(m);
  const pulo = m.formato === 'FOLHA' ? Math.min(Math.max(1, inicio), capacidade) - 1 : 0;
  return Array.from({ length: total }, (_, i) => {
    const vaga = pulo + i;
    const naPagina = vaga % capacidade;
    const linha = Math.floor(naPagina / m.colunas);
    const coluna = naPagina % m.colunas;
    return {
      pagina: Math.floor(vaga / capacidade),
      xMm: arredondar(m.margemEsquerdaMm + coluna * (m.larguraMm + m.espacoHorizontalMm)),
      yMm:
        m.formato === 'ROLO'
          ? 0
          : arredondar(m.margemSuperiorMm + linha * (m.alturaMm + m.espacoVerticalMm)),
    };
  });
}

function arredondar(mm: number): number {
  return Math.round(mm * 100) / 100;
}

/* ── Modelos prontos ─────────────────────────────────────────────────────── */

const TUDO: ConteudoEtiqueta = {
  nome: true,
  detalhe: true,
  preco: true,
  codigoBarras: true,
  sku: true,
};

function folha(
  nome: string,
  larguraMm: number,
  alturaMm: number,
  colunas: number,
  linhas: number,
  espacoHorizontalMm: number,
): CamposModeloEtiqueta {
  const medidas: MedidasEtiqueta = {
    formato: 'FOLHA',
    larguraMm,
    alturaMm,
    colunas,
    linhas,
    espacoHorizontalMm,
    espacoVerticalMm: 0,
    margemSuperiorMm: 0,
    margemEsquerdaMm: 0,
  };
  return { nome, ...medidas, ...margensCentralizadas(medidas), dpi: 600, conteudo: TUDO };
}

function rolo(
  nome: string,
  larguraMm: number,
  alturaMm: number,
  colunas: number,
  espacoHorizontalMm: number,
  conteudo: ConteudoEtiqueta = TUDO,
): CamposModeloEtiqueta {
  return {
    nome,
    formato: 'ROLO',
    larguraMm,
    alturaMm,
    colunas,
    linhas: null,
    espacoHorizontalMm,
    espacoVerticalMm: 0,
    margemSuperiorMm: 0,
    margemEsquerdaMm: colunas > 1 ? 1 : 0,
    dpi: 203,
    conteudo,
  };
}

/**
 * Pontos de partida comuns no mercado. As folhas vêm centralizadas: confira com a página de
 * teste e ajuste as margens (cada marca de papel tem pequenas diferenças).
 */
export const MODELOS_PRONTOS: CamposModeloEtiqueta[] = [
  rolo('Rolo 40 × 25 mm', 40, 25, 1, 0),
  rolo('Rolo 50 × 30 mm', 50, 30, 1, 0),
  rolo('Rolo 2 colunas 40 × 25 mm', 40, 25, 2, 3),
  rolo('Rolo 3 colunas 33 × 22 mm', 33, 22, 3, 2, { ...TUDO, sku: false }),
  folha('Folha A4, 65 por folha (38,2 × 21,2 mm)', 38.2, 21.2, 5, 13, 2.5),
  folha('Folha A4, 33 por folha (63,5 × 25,4 mm)', 63.5, 25.4, 3, 11, 2.5),
  folha('Folha A4, 21 por folha (63,5 × 38,1 mm)', 63.5, 38.1, 3, 7, 2.5),
];

/* ── Código de barras EAN-13 ─────────────────────────────────────────────── */

/** Padrões do lado esquerdo (conjunto A, paridade ímpar), dígitos 0 a 9. */
const CONJUNTO_A = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];
/** Lado direito (conjunto C): o inverso do A. */
const CONJUNTO_C = CONJUNTO_A.map((p) => [...p].map((b) => (b === '0' ? '1' : '0')).join(''));
/** Lado esquerdo, paridade par (conjunto B): o C de trás para a frente. */
const CONJUNTO_B = CONJUNTO_C.map((p) => [...p].reverse().join(''));
/** O primeiro dígito não vira barra: ele escolhe A ou B para cada dígito do lado esquerdo. */
const PARIDADES = [
  'AAAAAA',
  'AABABB',
  'AABBAB',
  'AABBBA',
  'ABAABB',
  'ABBAAB',
  'ABBBAA',
  'ABABAB',
  'ABABBA',
  'ABBABA',
];

/** Módulos de um EAN-13 (3 + 42 + 5 + 42 + 3) e a zona clara exigida de cada lado. */
export const MODULOS_EAN13 = 95;
export const ZONA_CLARA_EAN13 = { esquerda: 11, direita: 7 } as const;

/** 13 dígitos com o verificador certo. */
export function ean13Valido(codigo: string): boolean {
  return (
    /^\d{13}$/.test(codigo) && digitoVerificadorGtin(codigo.slice(0, 12)) === Number(codigo[12])
  );
}

/** As 95 faixas do EAN-13: "1" é barra, "0" é espaço. */
export function barrasEan13(codigo: string): string {
  if (!ean13Valido(codigo)) throw new Error(`EAN-13 inválido: ${codigo}`);
  const d = [...codigo].map(Number);
  const paridade = PARIDADES[d[0]!]!;
  let barras = '101';
  for (let i = 1; i <= 6; i++) {
    barras += (paridade[i - 1] === 'A' ? CONJUNTO_A : CONJUNTO_B)[d[i]!];
  }
  barras += '01010';
  for (let i = 7; i <= 12; i++) barras += CONJUNTO_C[d[i]!];
  return barras + '101';
}

/** Menor e maior largura de módulo (barra mais fina) aceitas, em mm. */
export const MODULO_MINIMO_MM = 0.2;
export const MODULO_MAXIMO_MM = 0.4;

/**
 * Largura do módulo para caber em `larguraMm` com as zonas claras (regra ET5): um número inteiro
 * de pontos da impressora, para todas as barras finas saírem iguais. `null` se não couber nem com
 * o mínimo.
 */
export function moduloEan13Mm(larguraMm: number, dpi: number): number | null {
  const ponto = 25.4 / dpi;
  const modulos = MODULOS_EAN13 + ZONA_CLARA_EAN13.esquerda + ZONA_CLARA_EAN13.direita;
  const pontos = Math.min(
    Math.floor(larguraMm / modulos / ponto + 1e-9),
    Math.floor(MODULO_MAXIMO_MM / ponto + 1e-9),
  );
  const modulo = pontos * ponto;
  return modulo + 1e-9 >= MODULO_MINIMO_MM ? modulo : null;
}

/**
 * Onde as barras começam dentro da etiqueta (regra ET5): centralizadas, com a borda esquerda
 * num ponto inteiro da impressora contado do início da página. Fora da grade de pontos, a
 * impressora arredonda cada barra para um lado e as barras finas saem com larguras diferentes
 * (o leitor não lê).
 */
export function inicioBarrasMm(
  xEtiquetaMm: number,
  larguraEtiquetaMm: number,
  moduloMm: number,
  dpi: number,
): number {
  const ponto = 25.4 / dpi;
  const centralizado = xEtiquetaMm + (larguraEtiquetaMm - MODULOS_EAN13 * moduloMm) / 2;
  return Math.round(centralizado / ponto) * ponto - xEtiquetaMm;
}

/* ── Impressão e consultas ───────────────────────────────────────────────── */

const listaIdsSchema = z
  .array(idSchema)
  .min(1)
  .max(ITENS_MAXIMOS_IMPRESSAO)
  .refine((ids) => new Set(ids).size === ids.length, 'Item repetido na lista.');

export const dadosEtiquetasSchema = z.object({ variacaoIds: listaIdsSchema });
export type DadosEtiquetas = z.infer<typeof dadosEtiquetasSchema>;

export const codigosInternosSchema = dadosEtiquetasSchema;
export type CodigosInternos = DadosEtiquetas;

export const itemImpressaoSchema = z.object({
  variacaoId: idSchema,
  quantidade: z.number().int().min(1).max(QUANTIDADE_MAXIMA_POR_ITEM),
});

export const imprimirEtiquetasSchema = z
  .object({
    modeloId: idSchema,
    itens: z.array(itemImpressaoSchema).min(1).max(ITENS_MAXIMOS_IMPRESSAO),
  })
  .superRefine((d, ctx) => {
    const ids = d.itens.map((i) => i.variacaoId);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', path: ['itens'], message: 'Item repetido na lista.' });
    }
    if (d.itens.reduce((a, i) => a + i.quantidade, 0) > ETIQUETAS_MAXIMAS_IMPRESSAO) {
      ctx.addIssue({
        code: 'custom',
        path: ['itens'],
        message: `No máximo ${ETIQUETAS_MAXIMAS_IMPRESSAO} etiquetas por impressão.`,
      });
    }
  });
export type ImprimirEtiquetas = z.infer<typeof imprimirEtiquetasSchema>;

/** O que pede etiqueta nova na loja (regra ET3). */
export const SITUACOES_PENDENTE = ['PRECO_ALTERADO', 'SEM_ETIQUETA'] as const;
export type SituacaoPendente = (typeof SITUACOES_PENDENTE)[number];

export const ROTULOS_SITUACAO_PENDENTE: Record<SituacaoPendente, string> = {
  PRECO_ALTERADO: 'Preço mudou desde a última etiqueta',
  SEM_ETIQUETA: 'Nunca tiveram etiqueta impressa',
};

export const filtroPendentesSchema = paginacaoSchema.extend({
  situacao: z.enum(SITUACOES_PENDENTE).default('PRECO_ALTERADO'),
  categoriaId: idSchema.optional(),
});
export type FiltroPendentes = z.infer<typeof filtroPendentesSchema>;

/** O que vai impresso numa etiqueta, lido na hora (regras ET1 e ET2). */
export interface DadosEtiquetaDto {
  variacaoId: string;
  produtoId: string;
  sku: string;
  /** Nome do produto. */
  nome: string;
  /** Cor, complemento e aparelhos ("Preto · iPhone 13, iPhone 14"). */
  detalhe: string;
  /** Preço de venda atual. */
  preco: number;
  /** EAN-13 das barras; `null` quando o item não tem código próprio (regra ET1). */
  codigoBarras: string | null;
  ativo: boolean;
}

export interface ItemImpressaoDto extends DadosEtiquetaDto {
  quantidade: number;
}

export interface ImpressaoEtiquetasDto {
  id: string;
  criadoEm: string;
  totalEtiquetas: number;
  itens: ItemImpressaoDto[];
}

export interface PendenteEtiquetaDto extends DadosEtiquetaDto {
  saldo: number;
  /** Última etiqueta impressa na loja. */
  ultimaImpressao: { preco: number; em: string } | null;
}

export interface ListaPendentesDto extends Pagina<PendenteEtiquetaDto> {
  resumo: Record<SituacaoPendente, number>;
}

export interface CodigosInternosDto {
  /** Quantos itens ganharam código interno agora. */
  gerados: number;
  itens: DadosEtiquetaDto[];
}
