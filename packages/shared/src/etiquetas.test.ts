import { describe, expect, it } from 'vitest';
import {
  barrasEan13,
  capacidadePagina,
  criarModeloEtiquetaSchema,
  ean13Valido,
  imprimirEtiquetasSchema,
  inicioBarrasMm,
  margensCentralizadas,
  type MedidasEtiqueta,
  MODELOS_PRONTOS,
  moduloEan13Mm,
  posicoesEtiquetas,
  tamanhoPagina,
} from './etiquetas.js';
import { codigoInterno } from './sku.js';

const folha65: MedidasEtiqueta = {
  formato: 'FOLHA',
  larguraMm: 38.2,
  alturaMm: 21.2,
  colunas: 5,
  linhas: 13,
  espacoHorizontalMm: 2.5,
  espacoVerticalMm: 0,
  margemSuperiorMm: 10.7,
  margemEsquerdaMm: 4.5,
};

const rolo3: MedidasEtiqueta = {
  formato: 'ROLO',
  larguraMm: 33,
  alturaMm: 22,
  colunas: 3,
  linhas: null,
  espacoHorizontalMm: 2,
  espacoVerticalMm: 0,
  margemSuperiorMm: 0,
  margemEsquerdaMm: 1,
};

/** Larguras das faixas seguidas ("101" → [1, 1, 1]). */
function larguras(barras: string): number[] {
  return barras.match(/1+|0+/g)!.map((f) => f.length);
}

describe('código de barras EAN-13', () => {
  it('confere o dígito verificador', () => {
    expect(ean13Valido('7891234567895')).toBe(true);
    expect(ean13Valido('7891234567894')).toBe(false);
    expect(ean13Valido('789123456789')).toBe(false);
    expect(ean13Valido(codigoInterno(42))).toBe(true);
  });

  it('gera 95 módulos com as guardas e 2 barras por dígito', () => {
    const barras = barrasEan13('4006381333931');
    expect(barras).toHaveLength(95);
    expect(barras.slice(0, 3)).toBe('101');
    expect(barras.slice(45, 50)).toBe('01010');
    expect(barras.slice(92)).toBe('101');
    for (let i = 0; i < 12; i++) {
      const inicio = i < 6 ? 3 + i * 7 : 50 + (i - 6) * 7;
      const digito = barras.slice(inicio, inicio + 7);
      // Cada dígito: 7 módulos, 2 barras e 2 espaços, faixas de 1 a 4 módulos.
      expect(larguras(digito).reduce((a, b) => a + b, 0)).toBe(7);
      expect(digito.match(/1+/g)).toHaveLength(2);
      expect(Math.max(...larguras(digito))).toBeLessThanOrEqual(4);
      // Lado esquerdo começa com espaço; o direito, com barra.
      expect(digito[0]).toBe(i < 6 ? '0' : '1');
    }
  });

  it('o primeiro dígito escolhe a paridade do lado esquerdo', () => {
    const paridades = (codigo: string) => {
      const barras = barrasEan13(codigo);
      return Array.from({ length: 6 }, (_, i) => {
        const uns = [...barras.slice(3 + i * 7, 10 + i * 7)].filter((b) => b === '1').length;
        return uns % 2 === 1 ? 'A' : 'B';
      }).join('');
    };
    expect(paridades('4006381333931')).toBe('ABAABB');
    expect(paridades('7891234567895')).toBe('ABABAB');
    expect(paridades(codigoInterno(1))).toBe('AABBAB');
    // Lado direito: sempre paridade par.
    const barras = barrasEan13('7891234567895');
    for (let i = 0; i < 6; i++) {
      const uns = [...barras.slice(50 + i * 7, 57 + i * 7)].filter((b) => b === '1').length;
      expect(uns % 2).toBe(0);
    }
  });

  it('barras começam num ponto inteiro da impressora, perto do centro', () => {
    const ponto = 25.4 / 203;
    const modulo = moduloEan13Mm(33 - 2.4, 203)!;
    for (const x of [1, 36, 71, 4.5, 45.2]) {
      const inicio = inicioBarrasMm(x, 33, modulo, 203);
      const absoluto = (x + inicio) / ponto;
      expect(Math.abs(absoluto - Math.round(absoluto))).toBeLessThan(1e-6);
      // No máximo meio ponto fora do centro.
      expect(Math.abs(inicio - (33 - 95 * modulo) / 2)).toBeLessThanOrEqual(ponto / 2 + 1e-9);
    }
  });

  it('recusa código inválido', () => {
    expect(() => barrasEan13('7891234567894')).toThrow(/inválido/);
    expect(() => barrasEan13('ABC')).toThrow(/inválido/);
  });

  it('módulo em pontos inteiros da impressora, entre 0,2 e 0,4 mm', () => {
    // 203 dpi: ponto de 0,1251 mm. 40 mm / 113 módulos = 0,354 → 2 pontos (0,25 mm).
    expect(moduloEan13Mm(40, 203)).toBeCloseTo(2 * (25.4 / 203), 6);
    // Etiqueta larga: limitado a 0,4 mm (3 pontos = 0,375 mm).
    expect(moduloEan13Mm(100, 203)).toBeCloseTo(3 * (25.4 / 203), 6);
    // 600 dpi: ponto de 0,0423 mm; 32 mm / 113 = 0,283 → 6 pontos = 0,254 mm.
    expect(moduloEan13Mm(32, 600)).toBeCloseTo(6 * (25.4 / 600), 6);
    // Não cabe nem com o mínimo.
    expect(moduloEan13Mm(20, 203)).toBeNull();
  });
});

describe('disposição das etiquetas', () => {
  it('folha: grade a partir da margem, pulando para a próxima página', () => {
    expect(capacidadePagina(folha65)).toBe(65);
    expect(tamanhoPagina(folha65)).toEqual({ larguraMm: 210, alturaMm: 297 });
    const p = posicoesEtiquetas(folha65, 67);
    expect(p[0]).toEqual({ pagina: 0, xMm: 4.5, yMm: 10.7 });
    expect(p[1]).toEqual({ pagina: 0, xMm: 45.2, yMm: 10.7 });
    expect(p[5]).toEqual({ pagina: 0, xMm: 4.5, yMm: 31.9 });
    expect(p[64]).toEqual({ pagina: 0, xMm: 167.3, yMm: 265.1 });
    expect(p[65]).toEqual({ pagina: 1, xMm: 4.5, yMm: 10.7 });
  });

  it('folha aproveitada: começa na posição escolhida', () => {
    const p = posicoesEtiquetas(folha65, 3, 64);
    expect(p.map((x) => x.pagina)).toEqual([0, 0, 1]);
    expect(p[0]).toEqual({ pagina: 0, xMm: 126.6, yMm: 265.1 });
    expect(p[2]).toEqual({ pagina: 1, xMm: 4.5, yMm: 10.7 });
    // Posição fora da folha vale a última.
    expect(posicoesEtiquetas(folha65, 1, 999)[0]).toEqual({ pagina: 0, xMm: 167.3, yMm: 265.1 });
  });

  it('rolo: uma página por linha, do tamanho da linha', () => {
    expect(tamanhoPagina(rolo3)).toEqual({ larguraMm: 105, alturaMm: 22 });
    const p = posicoesEtiquetas(rolo3, 4, 5);
    expect(p).toEqual([
      { pagina: 0, xMm: 1, yMm: 0 },
      { pagina: 0, xMm: 36, yMm: 0 },
      { pagina: 0, xMm: 71, yMm: 0 },
      { pagina: 1, xMm: 1, yMm: 0 },
    ]);
  });

  it('margens centralizadas na A4', () => {
    expect(margensCentralizadas(folha65)).toEqual({
      margemSuperiorMm: 10.7,
      margemEsquerdaMm: 4.5,
    });
  });
});

describe('modelos', () => {
  const base = {
    nome: 'Teste',
    dpi: 203,
    conteudo: { nome: true, detalhe: true, preco: true, codigoBarras: true, sku: false },
  };

  it('os modelos prontos são válidos', () => {
    for (const m of MODELOS_PRONTOS) {
      expect(criarModeloEtiquetaSchema.safeParse(m).success, m.nome).toBe(true);
    }
  });

  it('folha precisa caber no A4; rolo não tem linhas', () => {
    expect(criarModeloEtiquetaSchema.safeParse({ ...base, ...folha65 }).success).toBe(true);
    const larga = criarModeloEtiquetaSchema.safeParse({ ...base, ...folha65, colunas: 6 });
    expect(larga.error?.issues[0]?.message).toMatch(/largura da folha/);
    const alta = criarModeloEtiquetaSchema.safeParse({ ...base, ...folha65, linhas: 14 });
    expect(alta.error?.issues[0]?.message).toMatch(/altura da folha/);
    expect(criarModeloEtiquetaSchema.safeParse({ ...base, ...rolo3 }).success).toBe(true);
    expect(criarModeloEtiquetaSchema.safeParse({ ...base, ...rolo3, linhas: 2 }).success).toBe(
      false,
    );
    expect(criarModeloEtiquetaSchema.safeParse({ ...base, ...rolo3, colunas: 4 }).success).toBe(
      false,
    );
  });

  it('pede ao menos uma informação na etiqueta', () => {
    const vazio = criarModeloEtiquetaSchema.safeParse({
      ...base,
      ...rolo3,
      conteudo: { nome: false, detalhe: false, preco: false, codigoBarras: false, sku: false },
    });
    expect(vazio.success).toBe(false);
  });

  it('impressão: sem item repetido e até 3000 etiquetas', () => {
    const id = '0193e4a0-0000-7000-8000-000000000001';
    const outro = '0193e4a0-0000-7000-8000-000000000002';
    const modeloId = '0193e4a0-0000-7000-8000-000000000003';
    expect(
      imprimirEtiquetasSchema.safeParse({ modeloId, itens: [{ variacaoId: id, quantidade: 3 }] })
        .success,
    ).toBe(true);
    expect(
      imprimirEtiquetasSchema.safeParse({
        modeloId,
        itens: [
          { variacaoId: id, quantidade: 1 },
          { variacaoId: id, quantidade: 1 },
        ],
      }).success,
    ).toBe(false);
    expect(
      imprimirEtiquetasSchema.safeParse({
        modeloId,
        itens: [
          { variacaoId: id, quantidade: 999 },
          { variacaoId: outro, quantidade: 999 },
          { variacaoId: modeloId, quantidade: 999 },
          { variacaoId: '0193e4a0-0000-7000-8000-000000000004', quantidade: 4 },
        ],
      }).error?.issues[0]?.message,
    ).toMatch(/3000/);
  });
});
