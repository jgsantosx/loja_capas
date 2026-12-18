/** Valor de célula: texto, número inteiro ou vazio. */
export type Celula = string | number | null;

/** Nome de arquivo sem acentos nem espaços ("Atacado São Jorge" → "atacado-sao-jorge"). */
export function nomeDeArquivo(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

/** Começo de célula que o Excel e o LibreOffice leem como fórmula (injeção de fórmula em CSV). */
const INICIO_DE_FORMULA = /^[=+\-@\t\r]/;
/** Número no formato da planilha ("12", "-12,50"), como `valorPlanilha` gera: não é fórmula. */
const NUMERO_PLANILHA = /^-?\d+(,\d+)?$/;

/**
 * Texto da célula. Texto que começa com `=`, `+`, `-`, `@`, tab ou CR ganha um `'` na frente,
 * para o Excel mostrar o texto em vez de executar a fórmula (ex.: um nome `=HYPERLINK(…)`).
 * Números (inclusive os de `valorPlanilha`, como "-12,50") continuam números.
 */
function textoCelula(v: Celula): string {
  if (v === null) return '';
  if (typeof v === 'number') return String(v);
  return INICIO_DE_FORMULA.test(v) && !NUMERO_PLANILHA.test(v) ? `'${v}` : v;
}

/** Conteúdo CSV com ";" e marca de UTF-8, que o Excel em português abre direto com acentos. */
export function textoCsv(linhas: Celula[][]): string {
  const campo = (v: Celula) => {
    const texto = textoCelula(v);
    return /[";\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
  };
  return (
    String.fromCharCode(0xfeff) + linhas.map((l) => l.map(campo).join(';')).join('\r\n') + '\r\n'
  );
}

/** Baixa as linhas como planilha (`nome` sem extensão). */
export function baixarCsv(nome: string, linhas: Celula[][]) {
  const url = URL.createObjectURL(new Blob([textoCsv(linhas)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${nomeDeArquivo(nome)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Centavos como número da planilha em português ("1234,50", sem "R$" nem milhar). */
export function valorPlanilha(centavos: number): string {
  const negativo = centavos < 0;
  const abs = Math.abs(centavos);
  return `${negativo ? '-' : ''}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}
