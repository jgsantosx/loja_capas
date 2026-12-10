import {
  type CompatibilidadeEntrada,
  gerarGrade,
  normalizarChave,
  sugerirSku,
  type variacaoEntradaSchema,
} from '@loja/shared';
import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  Group,
  MultiSelect,
  Paper,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import type { z } from 'zod';
import { opcoes, useConectores, useCores } from '../../api/cadastros';
import { precoDoTexto, validarPreco } from '../../componentes/preco';
import { type ModeloEscolhido, SeletorModelos } from '../../componentes/SeletorModelos';

/** Uma linha da grade (um SKU a criar), ainda editável. */
export interface LinhaGrade {
  chave: string;
  compatibilidades: CompatibilidadeEntrada[];
  modelos: string[];
  conector: string | null;
  corId: string | null;
  corNome: string | null;
  complemento: string;
  sku: string;
  preco: string;
  codigo: string;
  gerarInterno: boolean;
}

export type VariacaoEnvio = z.input<typeof variacaoEntradaSchema>;

interface Regras {
  exigeCompatibilidade: boolean;
  usaCor: boolean;
}

const chaveLinha = (l: Pick<LinhaGrade, 'corId' | 'complemento' | 'compatibilidades'>) =>
  [
    l.corId ?? '-',
    normalizarChave(l.complemento),
    l.compatibilidades
      .map((c) => ('modeloAparelhoId' in c ? `m:${c.modeloAparelhoId}` : `c:${c.conectorId}`))
      .sort()
      .join(','),
  ].join('|');

/** "iPhone 13, USB-C (conector)". */
export const descricaoAparelhos = (l: Pick<LinhaGrade, 'modelos' | 'conector'>) =>
  [...l.modelos, ...(l.conector ? [`${l.conector} (conector)`] : [])].join(', ');

/** Erro a mostrar antes de enviar (preço inválido), ou `null`. */
export function erroNasLinhas(linhas: LinhaGrade[]): string | null {
  const invalida = linhas.find((l) => validarPreco(l.preco, true));
  if (!invalida) return null;
  const qual = [descricaoAparelhos(invalida), invalida.corNome, invalida.complemento.trim()]
    .filter(Boolean)
    .join(' · ');
  return `Preço inválido na variação ${qual || invalida.sku || 'sem aparelho'}: use o formato 49,90.`;
}

export function paraVariacoes(linhas: LinhaGrade[]): VariacaoEnvio[] {
  return linhas.map((l) => ({
    sku: l.sku.trim() || undefined,
    corId: l.corId,
    complemento: l.complemento.trim() || null,
    precoVenda: precoDoTexto(l.preco),
    compatibilidades: l.compatibilidades,
    codigosBarras: l.codigo.trim() ? [l.codigo.trim()] : [],
    gerarCodigoInterno: l.gerarInterno,
  }));
}

function sugestao(nomeProduto: string, l: LinhaGrade) {
  return sugerirSku({
    produto: nomeProduto || 'Produto',
    modelos: l.modelos,
    conector: l.conector,
    cor: l.corNome,
    complemento: l.complemento,
  });
}

interface Props {
  regras: Regras | null;
  nomeProduto: string;
  precoProduto: string;
  linhas: LinhaGrade[];
  aoMudar: (linhas: LinhaGrade[]) => void;
}

/**
 * Monta as variações combinando aparelhos × cores (decisão 2). Cada modelo vira um SKU, ou
 * todos os modelos escolhidos ficam num SKU só (capinha que serve em iPhone 13 e 14).
 * O SKU fica vazio para o sistema sugerir (a sugestão aparece como dica) ou pode ser digitado.
 */
export function GeradorGrade({ regras, nomeProduto, precoProduto, linhas, aoMudar }: Props) {
  const cores = useCores();
  const conectores = useConectores();
  const [modelos, setModelos] = useState<ModeloEscolhido[]>([]);
  const [conectorIds, setConectorIds] = useState<string[]>([]);
  const [juntos, setJuntos] = useState(false);
  const [corIds, setCorIds] = useState<string[]>([]);
  const [complemento, setComplemento] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);

  if (!regras) {
    return <Text c="dimmed">Escolha a categoria para montar as variações.</Text>;
  }

  const adicionar = () => {
    const temAparelho = modelos.length > 0 || conectorIds.length > 0;
    if (regras.exigeCompatibilidade && !temAparelho) {
      return setAviso('Esta categoria exige aparelho: escolha ao menos um modelo ou conector.');
    }
    if (regras.usaCor && corIds.length === 0) {
      return setAviso('Esta categoria usa cor: escolha ao menos uma cor.');
    }
    const grupos: CompatibilidadeEntrada[][] =
      juntos && modelos.length > 0
        ? [modelos.map((m) => ({ modeloAparelhoId: m.id }))]
        : modelos.map((m) => [{ modeloAparelhoId: m.id }]);
    grupos.push(...conectorIds.map((id) => [{ conectorId: id }]));
    const nomeModelo = new Map(modelos.map((m) => [m.id, m.nome]));
    const nomeConector = new Map((conectores.data ?? []).map((c) => [c.id, c.nome]));
    const nomeCor = new Map((cores.data ?? []).map((c) => [c.id, c.nome]));

    const existentes = new Set(linhas.map(chaveLinha));
    const novas = gerarGrade(grupos, regras.usaCor ? corIds : [])
      .map(({ compatibilidades, cor }): LinhaGrade => {
        const conector = compatibilidades.find((c) => 'conectorId' in c);
        return {
          chave: crypto.randomUUID(),
          compatibilidades,
          modelos: compatibilidades.flatMap((c) =>
            'modeloAparelhoId' in c ? [nomeModelo.get(c.modeloAparelhoId)!] : [],
          ),
          conector:
            conector && 'conectorId' in conector ? nomeConector.get(conector.conectorId)! : null,
          corId: cor,
          corNome: cor ? nomeCor.get(cor)! : null,
          complemento,
          sku: '',
          preco: '',
          codigo: '',
          gerarInterno: false,
        };
      })
      .filter((l) => !existentes.has(chaveLinha(l)));
    setAviso(novas.length === 0 ? 'Essas combinações já estão na grade.' : null);
    aoMudar([...linhas, ...novas]);
    setModelos([]);
    setConectorIds([]);
  };

  const alterar = (chave: string, mudanca: Partial<LinhaGrade>) =>
    aoMudar(linhas.map((l) => (l.chave === chave ? { ...l, ...mudanca } : l)));

  return (
    <Stack>
      <Paper withBorder p="sm" bg="gray.0">
        <Stack gap="sm">
          <SimpleGrid cols={{ base: 1, md: 2 }}>
            <SeletorModelos value={modelos} onChange={setModelos} />
            <MultiSelect
              label="Conectores"
              description="Para cabos e carregadores: serve em todo aparelho com o conector"
              data={opcoes(conectores.data)}
              value={conectorIds}
              onChange={setConectorIds}
              clearable
            />
          </SimpleGrid>
          {modelos.length > 1 && (
            <SegmentedControl
              value={juntos ? 'juntos' : 'separados'}
              onChange={(v) => setJuntos(v === 'juntos')}
              data={[
                { value: 'separados', label: 'Um SKU por modelo' },
                { value: 'juntos', label: 'Um SKU para todos esses modelos' },
              ]}
            />
          )}
          <SimpleGrid cols={{ base: 1, md: 2 }}>
            {regras.usaCor && (
              <MultiSelect
                label="Cores"
                searchable
                clearable
                data={opcoes(cores.data)}
                value={corIds}
                onChange={setCorIds}
              />
            )}
            <TextInput
              label="Complemento (opcional)"
              description='Diferencia variações além da cor e aparelho: "1 metro", "20W"'
              value={complemento}
              onChange={(e) => setComplemento(e.currentTarget.value)}
            />
          </SimpleGrid>
          {aviso && (
            <Alert color="yellow" withCloseButton onClose={() => setAviso(null)}>
              {aviso}
            </Alert>
          )}
          <Group>
            <Button leftSection={<IconPlus size={16} />} variant="light" onClick={adicionar}>
              Adicionar à grade
            </Button>
            <Text size="sm" c="dimmed">
              Gera uma variação para cada combinação escolhida.
            </Text>
          </Group>
        </Stack>
      </Paper>

      {linhas.length > 0 && (
        <Table.ScrollContainer minWidth={900}>
          <Table verticalSpacing={4}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Aparelho</Table.Th>
                <Table.Th>Cor</Table.Th>
                <Table.Th>Complemento</Table.Th>
                <Table.Th w={190}>SKU</Table.Th>
                <Table.Th w={120}>Preço</Table.Th>
                <Table.Th w={170}>Código de barras</Table.Th>
                <Table.Th w={70}>Interno</Table.Th>
                <Table.Th w={40} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {linhas.map((l) => (
                <Table.Tr key={l.chave}>
                  <Table.Td>
                    <Text size="sm">{descricaoAparelhos(l) || '—'}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{l.corNome ?? '—'}</Text>
                  </Table.Td>
                  <Table.Td>
                    <TextInput
                      size="xs"
                      aria-label="Complemento"
                      value={l.complemento}
                      onChange={(e) => alterar(l.chave, { complemento: e.currentTarget.value })}
                    />
                  </Table.Td>
                  <Table.Td>
                    <TextInput
                      size="xs"
                      aria-label="SKU"
                      placeholder={sugestao(nomeProduto, l)}
                      value={l.sku}
                      onChange={(e) =>
                        alterar(l.chave, { sku: e.currentTarget.value.toUpperCase() })
                      }
                      styles={{ input: { fontFamily: 'monospace' } }}
                    />
                  </Table.Td>
                  <Table.Td>
                    <TextInput
                      size="xs"
                      aria-label="Preço"
                      leftSection="R$"
                      placeholder={precoProduto || 'padrão'}
                      value={l.preco}
                      error={validarPreco(l.preco, true) ? true : undefined}
                      onChange={(e) => alterar(l.chave, { preco: e.currentTarget.value })}
                    />
                  </Table.Td>
                  <Table.Td>
                    <TextInput
                      size="xs"
                      aria-label="Código de barras"
                      value={l.codigo}
                      onChange={(e) => alterar(l.chave, { codigo: e.currentTarget.value })}
                    />
                  </Table.Td>
                  <Table.Td>
                    <Checkbox
                      aria-label="Gerar código interno"
                      checked={l.gerarInterno}
                      onChange={(e) => alterar(l.chave, { gerarInterno: e.currentTarget.checked })}
                    />
                  </Table.Td>
                  <Table.Td>
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      aria-label="Remover da grade"
                      onClick={() => aoMudar(linhas.filter((x) => x.chave !== l.chave))}
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
      {linhas.length > 0 && (
        <Text size="xs" c="dimmed">
          SKU em branco: o sistema usa a sugestão (acrescenta -2, -3… se já existir). Preço em
          branco: segue o preço do produto. &quot;Interno&quot; gera um código de barras para
          etiqueta.
        </Text>
      )}
    </Stack>
  );
}
