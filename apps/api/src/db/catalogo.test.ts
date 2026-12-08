import { describe, expect, it } from 'vitest';
import { codigoDeNome, conferirCodigosUnicos } from './catalogo.js';
import { CATALOGO_APARELHOS } from './dados/catalogo-aparelhos.js';

describe('catálogo padrão de aparelhos', () => {
  it('gera códigos estáveis a partir do nome', () => {
    expect(codigoDeNome('iPhone 15 Pro Max')).toBe('iphone-15-pro-max');
    expect(codigoDeNome('iPhone SE (2ª geração)')).toBe('iphone-se-2a-geracao');
    expect(codigoDeNome('Galaxy S24+')).toBe('galaxy-s24-plus');
    expect(codigoDeNome('Redmi Note 13 Pro+')).toBe('redmi-note-13-pro-plus');
  });

  it('não tem códigos repetidos', () => {
    expect(() => conferirCodigosUnicos()).not.toThrow();
  });

  it('iPhones até a linha 14 são Lightning; da 15 em diante, USB-C', () => {
    const apple = CATALOGO_APARELHOS.find((m) => m.codigo === 'apple')!;
    for (const modelo of apple.modelos) {
      const usbc = (modelo.ano ?? 0) >= 2023;
      expect(modelo.conector, modelo.nome).toBe(usbc ? 'usb-c' : 'lightning');
    }
  });
});
