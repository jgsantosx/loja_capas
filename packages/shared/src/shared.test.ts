import { describe, expect, it } from 'vitest';
import {
  CONFIGURACOES_PADRAO,
  cnpjValido,
  cpfValido,
  criarUsuarioSchema,
  documentoSchema,
  emailSchema,
  permissoesDoPapel,
  resolverConfiguracoes,
  temPermissao,
  tipoDocumento,
} from './index.js';

describe('CPF', () => {
  it('aceita CPF válido com e sem pontuação', () => {
    expect(cpfValido('529.982.247-25')).toBe(true);
    expect(cpfValido('52998224725')).toBe(true);
  });

  it('recusa dígito verificador errado, sequência repetida e tamanho errado', () => {
    expect(cpfValido('529.982.247-24')).toBe(false);
    expect(cpfValido('111.111.111-11')).toBe(false);
    expect(cpfValido('5299822472')).toBe(false);
  });
});

describe('CNPJ', () => {
  it('aceita CNPJ numérico', () => {
    expect(cnpjValido('11.222.333/0001-81')).toBe(true);
  });

  it('aceita CNPJ alfanumérico (exemplo oficial da Receita Federal)', () => {
    expect(cnpjValido('12.ABC.345/01DE-35')).toBe(true);
    expect(cnpjValido('12abc34501de35')).toBe(true);
  });

  it('recusa dígito errado, letra no dígito verificador e sequência repetida', () => {
    expect(cnpjValido('11.222.333/0001-82')).toBe(false);
    expect(cnpjValido('12ABC34501DE3A')).toBe(false);
    expect(cnpjValido('00.000.000/0000-00')).toBe(false);
  });

  it('documentoSchema identifica o tipo e normaliza', () => {
    expect(tipoDocumento('529.982.247-25')).toBe('CPF');
    expect(tipoDocumento('11.222.333/0001-81')).toBe('CNPJ');
    expect(documentoSchema.parse(' 12.abc.345/01de-35 ')).toBe('12ABC34501DE35');
    expect(documentoSchema.safeParse('123').success).toBe(false);
  });
});

describe('permissões (decisão 10)', () => {
  it('só gerente e admin cancelam venda e autorizam estoque negativo', () => {
    for (const p of ['vendas.cancelar', 'estoque.autorizar_negativo'] as const) {
      expect(temPermissao('ADMIN', p)).toBe(true);
      expect(temPermissao('GERENTE', p)).toBe(true);
      expect(temPermissao('VENDEDOR', p)).toBe(false);
    }
  });

  it('vendedor registra venda, mas não tem desconto sem limite', () => {
    expect(temPermissao('VENDEDOR', 'vendas.registrar')).toBe(true);
    expect(temPermissao('VENDEDOR', 'vendas.desconto_sem_limite')).toBe(false);
  });

  it('só admin gerencia usuários', () => {
    expect(permissoesDoPapel('GERENTE')).not.toContain('usuarios.gerenciar');
    expect(permissoesDoPapel('ADMIN')).toContain('usuarios.gerenciar');
  });
});

describe('configurações da empresa', () => {
  it('padrão: vendedor até 10% de desconto', () => {
    expect(CONFIGURACOES_PADRAO.descontoMaximoVendedorPct).toBe(10);
  });

  it('completa campos ausentes e descarta valores inválidos', () => {
    expect(
      resolverConfiguracoes({ descontoMaximoVendedorPct: 15, diasCoberturaReposicao: -3 }),
    ).toEqual({ ...CONFIGURACOES_PADRAO, descontoMaximoVendedorPct: 15 });
    expect(resolverConfiguracoes(null)).toEqual(CONFIGURACOES_PADRAO);
  });
});

describe('validação em pt-BR', () => {
  it('normaliza e-mail e traduz mensagens', () => {
    expect(emailSchema.parse('  Fulano@Loja.COM ')).toBe('fulano@loja.com');
    const r = criarUsuarioSchema.safeParse({ nome: 'A', email: 'x', senha: '123', papel: 'CHEFE' });
    expect(r.success).toBe(false);
    const mensagens = Object.fromEntries(r.error!.issues.map((i) => [i.path.join('.'), i.message]));
    expect(mensagens).toEqual({
      nome: 'Deve ter no mínimo 2 caracteres',
      email: 'E-mail inválido',
      senha: 'A senha deve ter no mínimo 8 caracteres',
      papel: 'Valor inválido. Opções: ADMIN, GERENTE, VENDEDOR',
    });
  });

  it('campo ausente vira "Campo obrigatório"', () => {
    const r = criarUsuarioSchema.safeParse({});
    expect(r.error!.issues.find((i) => i.path[0] === 'nome')?.message).toBe('Campo obrigatório');
  });
});
