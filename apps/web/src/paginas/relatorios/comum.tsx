import {
  diasEntre,
  type FiltroItensRelatorio,
  LIMITE_PERIODO_DIAS,
  formatarPreco,
  margemPct,
  type Periodo,
  periodoPredefinido,
  PERIODOS_PREDEFINIDOS,
  type PeriodoPredefinido,
} from '@loja/shared';
import { Box, Group, Paper, Stack, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';

/* ── Formatação ──────────────────────────────────────────────────────────── */

export const dinheiro = (centavos: number) => formatarPreco(centavos);

export const inteiro = (n: number) => n.toLocaleString('pt-BR');

/** "38,5%" ou "—" sem base. */
export function percentual(valor: number | null): string {
  return valor === null
    ? '—'
    : `${valor.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

export const margem = (lucro: number, faturamento: number) =>
  percentual(margemPct(lucro, faturamento));

/** Quanto `parte` é de `todo`, em %. */
export const participacao = (parte: number, todo: number) => percentual(margemPct(parte, todo));

/** "3 unidades", "1 unidade" */
export function unidades(n: number): string {
  return `${inteiro(n)} ${Math.abs(n) === 1 ? 'unidade' : 'unidades'}`;
}

/* ── Filtros na URL ──────────────────────────────────────────────────────── */

/** Hoje no fuso do navegador ("2026-12-11"). */
export function hoje(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const PERIODO_PADRAO: PeriodoPredefinido = 'ULTIMOS_30';

const FILTROS_ITENS = [
  'categoriaId',
  'tipoId',
  'marcaId',
  'marcaAparelhoId',
  'modeloAparelhoId',
] as const;

export type Mudancas = Record<string, string | null>;

/**
 * Filtros dos relatórios guardados na URL (dá para voltar, recarregar e mandar o link).
 * Período: um predefinido (`periodo`) ou datas escolhidas (`de` e `ate`).
 */
export function useFiltrosRelatorio() {
  const [params, setParams] = useSearchParams();
  const valor = (chave: string) => params.get(chave);
  const chave = valor('periodo');
  const predefinido = PERIODOS_PREDEFINIDOS.find((p) => p === chave) ?? null;
  const escolhido = valor('de') && valor('ate') ? { de: valor('de')!, ate: valor('ate')! } : null;
  const periodo: Periodo =
    predefinido || !escolhido
      ? periodoPredefinido(predefinido ?? PERIODO_PADRAO, hoje())
      : escolhido;
  const itens: FiltroItensRelatorio = Object.fromEntries(
    FILTROS_ITENS.map((k) => [k, valor(k) ?? undefined]),
  );
  /** Muda parâmetros; sem mexer em `pagina`, volta para a primeira página. */
  const alterar = (mudancas: Mudancas) =>
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual);
        for (const [k, v] of Object.entries(mudancas)) {
          if (v) novo.set(k, v);
          else novo.delete(k);
        }
        if (!('pagina' in mudancas)) novo.delete('pagina');
        return novo;
      },
      { replace: true },
    );
  const dias = diasEntre(periodo.de, periodo.ate) + 1;
  return {
    valor,
    periodo,
    /** Período aceito pela API (o aviso aparece nos filtros). */
    periodoValido: dias >= 1 && dias <= LIMITE_PERIODO_DIAS,
    /** O predefinido escolhido, ou `null` quando as datas foram digitadas. */
    predefinido: predefinido ?? (escolhido ? null : PERIODO_PADRAO),
    itens,
    temFiltroItens: FILTROS_ITENS.some((k) => valor(k)),
    alterar,
    limparItens: () => alterar(Object.fromEntries(FILTROS_ITENS.map((k) => [k, null]))),
  };
}

/* ── Peças da tela ───────────────────────────────────────────────────────── */

/** Indicador: rótulo, valor e uma linha de detalhe. */
export function Indicador({
  rotulo,
  valor,
  detalhe,
}: {
  rotulo: string;
  valor: string;
  detalhe?: ReactNode;
}) {
  return (
    <Paper withBorder p={{ base: 'sm', sm: 'md' }} aria-label={rotulo}>
      <Stack gap={2}>
        <Text size="sm" c="dimmed">
          {rotulo}
        </Text>
        <Text fz={{ base: 18, sm: 24 }} fw={600} lh={1.2}>
          {valor}
        </Text>
        {detalhe && (
          <Text size="xs" c="dimmed">
            {detalhe}
          </Text>
        )}
      </Stack>
    </Paper>
  );
}

/**
 * Barra fina de uma cor, proporcional ao maior valor da tabela, com o número ao lado
 * (a tabela é a leitura exata; a barra só ajuda a comparar).
 */
export function ValorComBarra({
  valor,
  maximo,
  texto,
}: {
  valor: number;
  maximo: number;
  texto: string;
}) {
  const largura = maximo > 0 && valor > 0 ? (valor / maximo) * 100 : 0;
  return (
    <Group gap="sm" wrap="nowrap" justify="flex-end">
      <Box style={{ flex: 1, minWidth: 60 }} aria-hidden>
        {largura > 0 && (
          <Box
            h={8}
            bg="blue.6"
            style={{ width: `${largura}%`, minWidth: 2, borderRadius: '0 4px 4px 0' }}
          />
        )}
      </Box>
      <Text
        size="sm"
        ta="right"
        style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}
      >
        {texto}
      </Text>
    </Group>
  );
}

/** Estilo das colunas de números (alinhadas pelo dígito). */
export const NUMERO = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' } as const;
