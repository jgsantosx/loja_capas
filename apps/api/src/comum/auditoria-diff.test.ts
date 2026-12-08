import { describe, expect, it } from 'vitest';
import { diferencas, sanitizar } from './auditoria-diff.js';

describe('sanitizar', () => {
  it('remove senhas, tokens e hashes em qualquer nível', () => {
    expect(
      sanitizar({
        nome: 'A',
        senhaHash: 'x',
        dados: { token: 'y', ok: 1 },
        lista: [{ senha: 'z' }],
      }),
    ).toEqual({ nome: 'A', dados: { ok: 1 }, lista: [{}] });
  });

  it('converte datas para texto ISO', () => {
    expect(sanitizar({ em: new Date('2026-01-02T03:04:05Z') })).toEqual({
      em: '2026-01-02T03:04:05.000Z',
    });
  });
});

describe('diferencas', () => {
  it('devolve só os campos alterados', () => {
    expect(diferencas({ nome: 'A', ativo: true, x: 1 }, { nome: 'B', ativo: true, x: 1 })).toEqual({
      antes: { nome: 'A' },
      depois: { nome: 'B' },
    });
  });

  it('compara listas e objetos pelo conteúdo e ignora atualizadoEm', () => {
    expect(diferencas({ l: [1, 2], atualizadoEm: 1 }, { l: [1, 2], atualizadoEm: 2 })).toBeNull();
    expect(diferencas({ l: [1] }, { l: [1, 2] })).toEqual({
      antes: { l: [1] },
      depois: { l: [1, 2] },
    });
  });

  it('nunca inclui campos sensíveis', () => {
    expect(diferencas({ senhaHash: 'a' }, { senhaHash: 'b' })).toBeNull();
  });
});
