import { describe, expect, it } from 'vitest';
import {
  atualizarCategoriaSchema,
  atualizarFornecedorSchema,
  cepSchema,
  criarCorSchema,
  criarFornecedorSchema,
  criarModeloSchema,
  normalizarChave,
  telefoneSchema,
} from './index.js';

describe('normalizarChave', () => {
  it('ignora acentos, maiúsculas e espaços extras', () => {
    expect(normalizarChave('  Película   3D ')).toBe('pelicula 3d');
    expect(normalizarChave('PRETO')).toBe(normalizarChave('preto'));
    expect(normalizarChave('Lilás')).toBe('lilas');
  });
});

describe('telefone', () => {
  it('aceita celular e fixo com qualquer pontuação e guarda só os dígitos', () => {
    expect(telefoneSchema.parse('(11) 98765-4321')).toBe('11987654321');
    expect(telefoneSchema.parse('+55 21 3456-7890')).toBe('2134567890');
    expect(telefoneSchema.parse('5511987654321')).toBe('11987654321');
  });

  it('recusa sem DDD, DDD com zero e celular sem o 9', () => {
    expect(telefoneSchema.safeParse('98765-4321').success).toBe(false);
    expect(telefoneSchema.safeParse('(01) 98765-4321').success).toBe(false);
    expect(telefoneSchema.safeParse('11 8765-43210').success).toBe(false);
  });
});

describe('CEP', () => {
  it('normaliza e valida 8 dígitos', () => {
    expect(cepSchema.parse('01310-100')).toBe('01310100');
    expect(cepSchema.safeParse('1310-100').success).toBe(false);
  });
});

describe('fornecedor', () => {
  it('só razão social é obrigatória; string vazia vira null', () => {
    const f = criarFornecedorSchema.parse({
      razaoSocial: ' Distribuidora Capas Ltda ',
      documento: '',
      telefone: '',
      email: '',
      uf: '',
      cidade: '',
    });
    expect(f).toEqual({
      razaoSocial: 'Distribuidora Capas Ltda',
      documento: null,
      telefone: null,
      email: null,
      uf: null,
      cidade: null,
    });
  });

  it('normaliza documento, telefones, CEP e e-mail', () => {
    const f = criarFornecedorSchema.parse({
      razaoSocial: 'Fornecedor X',
      documento: '11.222.333/0001-81',
      whatsapp: '(11) 99999-0000',
      cep: '01310-100',
      email: 'Vendas@Fornecedor.COM',
      uf: 'SP',
    });
    expect(f).toMatchObject({
      documento: '11222333000181',
      whatsapp: '11999990000',
      cep: '01310100',
      email: 'vendas@fornecedor.com',
    });
  });

  it('aponta cada campo inválido', () => {
    const r = criarFornecedorSchema.safeParse({
      documento: '123',
      telefone: '123',
      uf: 'XX',
      campoInventado: 1,
    });
    const campos = r.error!.issues.map((i) => i.path.join('.') || i.code);
    expect(campos).toEqual(
      expect.arrayContaining(['razaoSocial', 'documento', 'telefone', 'uf', 'unrecognized_keys']),
    );
  });

  it('na atualização, ausente = não mexe; null = limpa', () => {
    expect(atualizarFornecedorSchema.parse({ telefone: null })).toEqual({ telefone: null });
    expect(atualizarFornecedorSchema.parse({})).toEqual({});
  });
});

describe('cadastros', () => {
  it('cor: hex opcional, normalizado em maiúsculas', () => {
    expect(criarCorSchema.parse({ nome: 'Azul' })).toEqual({ nome: 'Azul', hex: null });
    expect(criarCorSchema.parse({ nome: 'Azul', hex: '#1e40af' }).hex).toBe('#1E40AF');
    expect(criarCorSchema.safeParse({ nome: 'Azul', hex: 'azul' }).success).toBe(false);
  });

  it('modelo: conector, ano e apelidos têm padrão', () => {
    const m = criarModeloSchema.parse({
      marcaAparelhoId: '01a2573a-6123-70e4-8682-8f49e56bd82d',
      nome: 'Galaxy A15 5G',
    });
    expect(m).toMatchObject({ conectorId: null, ano: null, apelidos: [] });
  });

  it('categoria: atualização parcial', () => {
    expect(atualizarCategoriaSchema.parse({ ativo: false })).toEqual({ ativo: false });
  });
});
