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

/** Conteúdo CSV com ";" e marca de UTF-8, que o Excel em português abre direto com acentos. */
export function textoCsv(linhas: Celula[][]): string {
  const campo = (v: Celula) => {
    const texto = v === null ? '' : String(v);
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
