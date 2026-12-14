import { describe, expect, it } from 'vitest';
import {
  agrupamentoSugerido,
  compararLinhasMovimento,
  diasEntre,
  filtroEstoqueParadoSchema,
  filtroRankingSchema,
  filtroRelatorioSchema,
  filtroVendasPeriodoSchema,
  fimDoGrupo,
  inicioDoGrupo,
  type LinhaMovimentoDto,
  margemPct,
  periodoPredefinido,
  rotuloGrupo,
  rotuloLinhaMovimento,
  somarDias,
  ticketMedio,
} from './relatorios.js';

describe('datas', () => {
  it('conta dias e soma dias atravessando mês e ano', () => {
    expect(diasEntre('2026-12-01', '2026-12-11')).toBe(10);
    expect(diasEntre('2026-12-11', '2026-12-11')).toBe(0);
    expect(diasEntre('2026-03-01', '2026-02-28')).toBe(-1);
    expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(somarDias('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('início e fim dos grupos: semana de segunda a domingo, mês inteiro', () => {
    // 11/12/2026 é sexta-feira.
    expect(inicioDoGrupo('2026-12-11', 'DIA')).toBe('2026-12-11');
    expect(inicioDoGrupo('2026-12-11', 'SEMANA')).toBe('2026-12-07');
    expect(inicioDoGrupo('2026-12-07', 'SEMANA')).toBe('2026-12-07');
    expect(inicioDoGrupo('2026-12-13', 'SEMANA')).toBe('2026-12-07');
    expect(inicioDoGrupo('2027-01-01', 'SEMANA')).toBe('2026-12-28');
    expect(inicioDoGrupo('2026-12-11', 'MES')).toBe('2026-12-01');
    expect(fimDoGrupo('2026-12-07', 'SEMANA')).toBe('2026-12-13');
    expect(fimDoGrupo('2026-12-01', 'MES')).toBe('2026-12-31');
    expect(fimDoGrupo('2028-02-01', 'MES')).toBe('2028-02-29');
    expect(fimDoGrupo('2026-12-11', 'DIA')).toBe('2026-12-11');
  });

  it('rótulos dos grupos', () => {
    expect(rotuloGrupo('2026-12-11', '2026-12-11', 'DIA')).toBe('sex 11/12');
    expect(rotuloGrupo('2026-12-07', '2026-12-13', 'SEMANA')).toBe('07/12 a 13/12');
    expect(rotuloGrupo('2026-12-10', '2026-12-13', 'SEMANA')).toBe('10/12 a 13/12');
    expect(rotuloGrupo('2026-12-01', '2026-12-31', 'MES')).toBe('dezembro/2026');
    expect(rotuloGrupo('2026-12-01', '2026-12-11', 'MES')).toBe('01/12 a 11/12');
    expect(rotuloGrupo('2026-12-11', '2026-12-11', 'MES')).toBe('11/12');
  });

  it('agrupamento sugerido pelo tamanho do período', () => {
    expect(agrupamentoSugerido('2026-12-01', '2026-12-31')).toBe('DIA');
    expect(agrupamentoSugerido('2026-10-01', '2026-12-31')).toBe('SEMANA');
    expect(agrupamentoSugerido('2026-01-01', '2026-12-31')).toBe('MES');
  });

  it('períodos predefinidos', () => {
    const hoje = '2026-12-11';
    expect(periodoPredefinido('HOJE', hoje)).toEqual({ de: hoje, ate: hoje });
    expect(periodoPredefinido('ULTIMOS_7', hoje)).toEqual({ de: '2026-12-05', ate: hoje });
    expect(periodoPredefinido('ULTIMOS_30', hoje)).toEqual({ de: '2026-11-12', ate: hoje });
    expect(periodoPredefinido('ULTIMOS_90', hoje)).toEqual({ de: '2026-09-13', ate: hoje });
    expect(periodoPredefinido('ESTE_MES', hoje)).toEqual({ de: '2026-12-01', ate: hoje });
    expect(periodoPredefinido('MES_PASSADO', hoje)).toEqual({
      de: '2026-11-01',
      ate: '2026-11-30',
    });
    expect(periodoPredefinido('MES_PASSADO', '2027-01-05')).toEqual({
      de: '2026-12-01',
      ate: '2026-12-31',
    });
    expect(periodoPredefinido('ESTE_ANO', hoje)).toEqual({ de: '2026-01-01', ate: hoje });
  });
});

describe('filtros', () => {
  it('período: datas válidas, fim depois do início e tamanho máximo', () => {
    expect(filtroRelatorioSchema.safeParse({ de: '2026-12-01', ate: '2026-12-11' }).success).toBe(
      true,
    );
    const invertido = filtroRelatorioSchema.safeParse({ de: '2026-12-11', ate: '2026-12-01' });
    expect(invertido.success).toBe(false);
    expect(invertido.error?.issues[0]?.message).toBe(
      'A data final não pode ser anterior à inicial.',
    );
    expect(filtroRelatorioSchema.safeParse({ de: '2026-12-01' }).success).toBe(false);
    expect(filtroRelatorioSchema.safeParse({ de: '2026-13-01', ate: '2026-12-11' }).success).toBe(
      false,
    );
    expect(filtroRelatorioSchema.safeParse({ de: '2024-12-31', ate: '2026-12-31' }).success).toBe(
      true,
    );
    expect(filtroRelatorioSchema.safeParse({ de: '2024-12-30', ate: '2026-12-31' }).success).toBe(
      false,
    );
  });

  it('por dia, no máximo 366 dias; por mês, até dois anos', () => {
    const ano = { de: '2026-01-01', ate: '2026-12-31' };
    expect(filtroVendasPeriodoSchema.parse(ano).agrupar).toBe('DIA');
    const longo = { de: '2025-06-01', ate: '2026-12-31' };
    const r = filtroVendasPeriodoSchema.safeParse(longo);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toContain('agrupe por semana ou mês');
    expect(filtroVendasPeriodoSchema.safeParse({ ...longo, agrupar: 'MES' }).success).toBe(true);
  });

  it('ranking: ordem e agrupamento com padrão', () => {
    const f = filtroRankingSchema.parse({ de: '2026-12-01', ate: '2026-12-11' });
    expect(f).toMatchObject({ ordem: 'VENDIDOS', agrupar: 'SKU', pagina: 1, porPagina: 20 });
    expect(
      filtroRankingSchema.safeParse({ de: '2026-12-01', ate: '2026-12-11', ordem: 'X' }).success,
    ).toBe(false);
  });

  it('estoque parado: dias e grupo de aparelho', () => {
    expect(filtroEstoqueParadoSchema.parse({}).dias).toBe(60);
    expect(filtroEstoqueParadoSchema.parse({ dias: '90' }).dias).toBe(90);
    expect(filtroEstoqueParadoSchema.safeParse({ dias: '3' }).success).toBe(false);
    const id = '019b0000-0000-7000-8000-000000000001';
    expect(filtroEstoqueParadoSchema.safeParse({ aparelho: `MODELO:${id}` }).success).toBe(true);
    expect(filtroEstoqueParadoSchema.safeParse({ aparelho: `CONECTOR:${id}` }).success).toBe(true);
    expect(filtroEstoqueParadoSchema.safeParse({ aparelho: 'NENHUM' }).success).toBe(true);
    expect(filtroEstoqueParadoSchema.safeParse({ aparelho: 'MODELO:abc' }).success).toBe(false);
    expect(filtroEstoqueParadoSchema.safeParse({ aparelho: `MARCA:${id}` }).success).toBe(false);
  });
});

describe('contas', () => {
  it('margem sobre o faturamento, com uma casa', () => {
    expect(margemPct(4000, 10000)).toBe(40);
    expect(margemPct(1, 3)).toBe(33.3);
    expect(margemPct(-500, 10000)).toBe(-5);
    expect(margemPct(0, 0)).toBeNull();
  });

  it('ticket médio arredondado', () => {
    expect(ticketMedio(10000, 3)).toBe(3333);
    expect(ticketMedio(0, 0)).toBeNull();
  });
});

describe('movimento do estoque', () => {
  const linha = (tipo: LinhaMovimentoDto['tipo'], motivo: LinhaMovimentoDto['motivo'] = null) => ({
    tipo,
    motivo,
    unidades: 0,
    custo: 0,
  });

  it('rótulos e ordem das linhas', () => {
    expect(rotuloLinhaMovimento(linha('SAIDA', 'AVARIA'))).toBe('Saídas: avaria / defeito');
    expect(rotuloLinhaMovimento(linha('VENDA_CANCELADA'))).toBe(
      'Vendas canceladas (voltaram ao estoque)',
    );
    const linhas = [
      linha('INVENTARIO_FALTA'),
      linha('SAIDA', 'BRINDE'),
      linha('VENDA'),
      linha('SAIDA', 'AVARIA'),
      linha('ENTRADA'),
    ].sort(compararLinhasMovimento);
    expect(linhas.map((l) => l.motivo ?? l.tipo)).toEqual([
      'ENTRADA',
      'VENDA',
      'AVARIA',
      'BRINDE',
      'INVENTARIO_FALTA',
    ]);
  });
});
