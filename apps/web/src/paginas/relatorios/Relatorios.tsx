import {
  diasEntre,
  LIMITE_PERIODO_DIAS,
  PERIODOS_PREDEFINIDOS,
  ROTULOS_PERIODO,
} from '@loja/shared';
import {
  Alert,
  Button,
  Collapse,
  Group,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconAdjustmentsHorizontal } from '@tabler/icons-react';
import { useState } from 'react';
import { opcoes, useCategorias, useLista, useMarcasAparelho } from '../../api/cadastros';
import { ExigeLoja } from '../../componentes/ExigeLoja';
import { SeletorModelo } from '../../componentes/SeletorModelos';
import { useSessaoAtiva } from '../../sessao/sessao';
import { hoje, useFiltrosRelatorio } from './comum';
import { EstoqueParado } from './EstoqueParado';
import { Movimento } from './Movimento';
import { RankingProdutos } from './RankingProdutos';
import { Resumo } from './Resumo';
import { VendasPeriodo } from './VendasPeriodo';

const ABAS = {
  resumo: 'Resumo',
  vendas: 'Vendas',
  produtos: 'Produtos',
  parado: 'Estoque parado',
  movimento: 'Entradas e saídas',
} as const;
type Aba = keyof typeof ABAS;

const PERSONALIZADO = 'PERSONALIZADO';

export function Relatorios() {
  const sessao = useSessaoAtiva();
  const filtros = useFiltrosRelatorio();
  const aba: Aba = (Object.keys(ABAS) as Aba[]).find((a) => a === filtros.valor('aba')) ?? 'resumo';
  return (
    <Stack>
      <div>
        <Title order={2}>Relatórios</Title>
        <Text size="sm" c="dimmed">
          Números de {sessao.lojaAtiva?.nome ?? 'sua loja'}, calculados a partir do histórico de
          vendas e movimentações.
        </Text>
      </div>
      <ExigeLoja>
        <Filtros semPeriodo={aba === 'parado'} />
        <Tabs
          value={aba}
          onChange={(v) =>
            filtros.alterar({ aba: v === 'resumo' ? null : v, aparelho: null, pagina: null })
          }
          keepMounted={false}
        >
          <Tabs.List>
            {(Object.keys(ABAS) as Aba[]).map((a) => (
              <Tabs.Tab key={a} value={a}>
                {ABAS[a]}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          <Tabs.Panel value="resumo" pt="md">
            <Resumo />
          </Tabs.Panel>
          <Tabs.Panel value="vendas" pt="md">
            <VendasPeriodo />
          </Tabs.Panel>
          <Tabs.Panel value="produtos" pt="md">
            <RankingProdutos />
          </Tabs.Panel>
          <Tabs.Panel value="parado" pt="md">
            <EstoqueParado />
          </Tabs.Panel>
          <Tabs.Panel value="movimento" pt="md">
            <Movimento />
          </Tabs.Panel>
        </Tabs>
      </ExigeLoja>
    </Stack>
  );
}

/** Período e filtros de itens, comuns a todas as abas. */
function Filtros({ semPeriodo }: { semPeriodo: boolean }) {
  const f = useFiltrosRelatorio();
  const categorias = useCategorias();
  const marcas = useLista('marcas');
  const marcasAparelho = useMarcasAparelho();
  const categoria = categorias.data?.find((c) => c.id === f.valor('categoriaId'));
  const dias = diasEntre(f.periodo.de, f.periodo.ate) + 1;
  // No celular os filtros de itens ficam recolhidos, para os números aparecerem logo.
  const celular = useMediaQuery('(max-width: 48em)');
  const [verFiltros, setVerFiltros] = useState(false);
  const filtrosAtivos = Object.values(f.itens).filter(Boolean).length;
  const alterarData = (campo: 'de' | 'ate', data: string) => {
    if (!data) return;
    f.alterar({ periodo: null, ...f.periodo, [campo]: data });
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        {semPeriodo ? (
          <Text size="sm" c="dimmed">
            Estoque parado não usa o período: olha a última venda de cada item até hoje.
          </Text>
        ) : (
          <Group align="flex-end" gap="sm">
            <Select
              label="Período"
              data={[
                ...PERIODOS_PREDEFINIDOS.map((p) => ({ value: p, label: ROTULOS_PERIODO[p] })),
                { value: PERSONALIZADO, label: 'Escolher datas' },
              ]}
              value={f.predefinido ?? PERSONALIZADO}
              onChange={(v) => {
                if (!v) return;
                if (v === PERSONALIZADO) {
                  f.alterar({ periodo: null, ...f.periodo });
                } else {
                  f.alterar({ periodo: v, de: null, ate: null });
                }
              }}
              allowDeselect={false}
              w={160}
            />
            <TextInput
              type="date"
              label="De"
              value={f.periodo.de}
              max={f.periodo.ate}
              onChange={(e) => alterarData('de', e.currentTarget.value)}
              w={150}
            />
            <TextInput
              type="date"
              label="Até"
              value={f.periodo.ate}
              min={f.periodo.de}
              max={hoje()}
              onChange={(e) => alterarData('ate', e.currentTarget.value)}
              w={150}
            />
            <Text size="sm" c="dimmed" pb={8}>
              {dias === 1 ? '1 dia' : `${dias} dias`}
            </Text>
          </Group>
        )}
        {!semPeriodo && (dias < 1 || dias > LIMITE_PERIODO_DIAS) && (
          <Alert color="yellow">
            {dias < 1
              ? 'A data final está antes da inicial.'
              : `Escolha um período de até ${LIMITE_PERIODO_DIAS} dias (dois anos).`}
          </Alert>
        )}
        {celular && (
          <Button
            variant={filtrosAtivos ? 'light' : 'default'}
            leftSection={<IconAdjustmentsHorizontal size={16} />}
            onClick={() => setVerFiltros((v) => !v)}
            aria-expanded={verFiltros}
            style={{ alignSelf: 'flex-start' }}
          >
            Filtrar itens{filtrosAtivos ? ` (${filtrosAtivos})` : ''}
          </Button>
        )}
        <Collapse expanded={!celular || verFiltros}>
          <SimpleGrid cols={{ base: 1, xs: 2, md: 5 }}>
            <Select
              label="Categoria"
              placeholder="Todas"
              clearable
              data={opcoes(categorias.data, [f.valor('categoriaId')])}
              value={f.valor('categoriaId')}
              onChange={(v) => f.alterar({ categoriaId: v, tipoId: null })}
            />
            <Select
              label="Tipo"
              placeholder={categoria ? 'Todos' : 'Escolha a categoria'}
              clearable
              disabled={!categoria}
              data={opcoes(categoria?.tipos, [f.valor('tipoId')])}
              value={f.valor('tipoId')}
              onChange={(v) => f.alterar({ tipoId: v })}
            />
            <Select
              label="Marca do acessório"
              placeholder="Todas"
              clearable
              searchable
              data={opcoes(marcas.data, [f.valor('marcaId')])}
              value={f.valor('marcaId')}
              onChange={(v) => f.alterar({ marcaId: v })}
            />
            <Select
              label="Marca do aparelho"
              placeholder="Todas"
              clearable
              searchable
              data={opcoes(marcasAparelho.data, [f.valor('marcaAparelhoId')])}
              value={f.valor('marcaAparelhoId')}
              onChange={(v) => f.alterar({ marcaAparelhoId: v })}
            />
            <SeletorModelo
              value={f.valor('modeloAparelhoId')}
              onChange={(v) => f.alterar({ modeloAparelhoId: v })}
            />
          </SimpleGrid>
        </Collapse>
        {f.temFiltroItens && (
          <Group justify="space-between">
            <Text size="sm" c="dimmed">
              Os números consideram só os itens que passam nos filtros.
            </Text>
            <Button variant="subtle" size="xs" onClick={f.limparItens}>
              Limpar filtros
            </Button>
          </Group>
        )}
      </Stack>
    </Paper>
  );
}
