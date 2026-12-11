import {
  CAMPOS_IMPORTACAO,
  type CampoImportacao,
  DESCRICAO_CAMPOS_IMPORTACAO,
  type LinhaImportacao,
  normalizarChave,
} from '@loja/shared';

/** Valor de uma célula como chega ao importador. */
export type Celula = string | number | null;

export interface Folha {
  nome: string;
  linhas: Celula[][];
}

/** Para cada campo, o índice da coluna da planilha (ou ausente). */
export type Mapeamento = Partial<Record<CampoImportacao, number>>;

/** Marca de UTF-8 que o Excel põe no início do CSV. */
const BOM_INICIAL = new RegExp(`^${String.fromCharCode(0xfeff)}`);

const CAMPOS_NUMERICOS = new Set<CampoImportacao>(['precoVenda', 'custo', 'quantidade']);

/** Lê .xlsx ou .csv. Planilhas antigas (.xls) precisam ser salvas como .xlsx antes. */
export async function lerArquivo(arquivo: File): Promise<Folha[]> {
  const nome = arquivo.name.toLowerCase();
  if (nome.endsWith('.xls')) {
    throw new Error(
      'Arquivo .xls (Excel antigo): abra no Excel e use "Salvar como" → Pasta de Trabalho (.xlsx) ou CSV.',
    );
  }
  if (nome.endsWith('.csv') || nome.endsWith('.txt')) {
    const { default: Papa } = await import('papaparse');
    const texto = decodificar(await arquivo.arrayBuffer());
    const r = Papa.parse<string[]>(texto, { skipEmptyLines: 'greedy' });
    return [{ nome: arquivo.name, linhas: r.data.map((l) => l.map((c) => c.trim() || null)) }];
  }
  const { default: lerXlsx } = await import('read-excel-file/browser');
  const folhas = await lerXlsx(arquivo);
  return folhas.map((f) => ({
    nome: f.sheet,
    linhas: f.data.map((linha) => linha.map(paraCelula)),
  }));
}

function paraCelula(v: string | number | boolean | Date | null): Celula {
  if (v === null) return null;
  if (v instanceof Date) return v.toLocaleDateString('pt-BR');
  if (typeof v === 'boolean') return v ? 'SIM' : 'NÃO';
  if (typeof v === 'string') return v.trim() || null;
  return v;
}

/**
 * CSV do Excel brasileiro costuma vir em Windows-1252 (acentos quebram se lidos como UTF-8).
 * Tenta UTF-8 estrito; se falhar, usa Windows-1252.
 */
export function decodificar(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(BOM_INICIAL, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/**
 * Sugere a coluna de cada campo pelo título (sinônimos comuns, sem acento/maiúscula). Primeiro
 * títulos iguais a um sinônimo; depois títulos compostos ("Preço de Venda (R$)"). O sinônimo
 * mais longo ganha: "Cód. Barras" é código de barras, não SKU ("cód").
 */
export function sugerirMapeamento(cabecalho: Celula[]): Mapeamento {
  const titulos = cabecalho.map((c) =>
    normalizarChave(String(c ?? ''))
      .replace(/[._:-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  const mapa: Mapeamento = {};
  const usadas = new Set<number>();
  const atribuir = (combina: (titulo: string, sinonimo: string) => boolean) => {
    const candidatos: { campo: CampoImportacao; coluna: number; peso: number }[] = [];
    for (const campo of CAMPOS_IMPORTACAO) {
      for (const sinonimo of DESCRICAO_CAMPOS_IMPORTACAO[campo].sinonimos.map(normalizarChave)) {
        titulos.forEach((t, coluna) => {
          if (t !== '' && combina(t, sinonimo)) {
            candidatos.push({ campo, coluna, peso: sinonimo.length });
          }
        });
      }
    }
    // Estável: no empate, vale a ordem dos campos e das colunas.
    candidatos.sort((a, b) => b.peso - a.peso);
    for (const c of candidatos) {
      if (mapa[c.campo] !== undefined || usadas.has(c.coluna)) continue;
      mapa[c.campo] = c.coluna;
      usadas.add(c.coluna);
    }
  };
  atribuir((t, s) => t === s);
  atribuir((t, s) => s.length >= 3 && new RegExp(`(^|\\s)${s}(\\s|$|\\()`).test(t));
  return mapa;
}

/** Campos mínimos: produto e categoria (itens novos) ou SKU (só atualizar estoque). */
export function faltaNoMapeamento(mapa: Mapeamento): string | null {
  const tem = (c: CampoImportacao) => mapa[c] !== undefined;
  if (tem('sku') || (tem('produto') && tem('categoria'))) return null;
  return 'Indique ao menos as colunas de Produto e Categoria (ou a de SKU, para só atualizar estoque).';
}

/**
 * Linhas no formato do importador. `linha` é o número da linha na planilha (como o Excel
 * mostra), para as mensagens de erro baterem com o arquivo. Linhas vazias são ignoradas.
 */
export function montarLinhas(
  folha: Folha,
  mapa: Mapeamento,
  temCabecalho: boolean,
): LinhaImportacao[] {
  const resultado: LinhaImportacao[] = [];
  folha.linhas.forEach((celulas, i) => {
    if (temCabecalho && i === 0) return;
    const linha: LinhaImportacao = { linha: i + 1 };
    let vazia = true;
    for (const campo of CAMPOS_IMPORTACAO) {
      const coluna = mapa[campo];
      if (coluna === undefined) continue;
      const valor = celulas[coluna] ?? null;
      if (valor === null || valor === '') continue;
      vazia = false;
      linha[campo] = CAMPOS_NUMERICOS.has(campo) ? valor : String(valor);
    }
    if (!vazia) resultado.push(linha);
  });
  return resultado;
}

/** Nome da coluna para o usuário: "B — Preço" (letra do Excel + título). */
export function nomeColuna(indice: number, titulo: Celula | undefined): string {
  let letra = '';
  for (let n = indice + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letra = String.fromCharCode(65 + ((n - 1) % 26)) + letra;
  }
  return titulo !== null && titulo !== undefined && titulo !== '' ? `${letra} — ${titulo}` : letra;
}
