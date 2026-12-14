import {
  CAMPOS_ETIQUETA,
  type CamposModeloEtiqueta,
  capacidadePagina,
  criarModeloEtiquetaSchema,
  type FormatoEtiqueta,
  FORMATOS_ETIQUETA,
  margensCentralizadas,
  type ModeloEtiquetaDto,
  MODELOS_PRONTOS,
  RESOLUCOES_ETIQUETA,
  ROTULOS_CAMPO_ETIQUETA,
  ROTULOS_FORMATO_ETIQUETA,
  tamanhoPagina,
} from '@loja/shared';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Loader,
  Modal,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
} from '@mantine/core';
import { IconEdit, IconPlus, IconPrinter } from '@tabler/icons-react';
import { useState } from 'react';
import { api, mensagemDeErro } from '../../api/cliente';
import { ETIQUETA_EXEMPLO, useModelosEtiqueta } from '../../api/etiquetas';
import { useMutacao } from '../../componentes/avisos';
import { AreaImpressao, Etiqueta, paginar, Previa } from './desenho';

type Rascunho = CamposModeloEtiqueta & { padrao: boolean; ativo: boolean };

const ROTULOS_DPI: Record<number, string> = {
  203: '203 dpi (a maioria das térmicas)',
  300: '300 dpi',
  600: 'Impressora comum (laser ou jato de tinta)',
};

function medidas(m: CamposModeloEtiqueta): string {
  const base = `${m.larguraMm.toLocaleString('pt-BR')} × ${m.alturaMm.toLocaleString('pt-BR')} mm`;
  return m.formato === 'FOLHA'
    ? `Folha A4 · ${base} · ${capacidadePagina(m)} por folha`
    : `Rolo · ${base}${m.colunas > 1 ? ` · ${m.colunas} colunas` : ''}`;
}

export function Modelos() {
  const modelos = useModelosEtiqueta();
  const [editando, setEditando] = useState<{ id: string | null; rascunho: Rascunho } | null>(null);
  const [pronto, setPronto] = useState<string | null>(null);
  const [teste, setTeste] = useState<ModeloEtiquetaDto | null>(null);

  if (modelos.isPending) return <Loader />;
  if (modelos.isError) return <Alert color="red">{mensagemDeErro(modelos.error)}</Alert>;

  const novo = () => {
    const base = MODELOS_PRONTOS.find((m) => m.nome === pronto) ?? MODELOS_PRONTOS[0]!;
    setEditando({
      id: null,
      rascunho: { ...base, padrao: modelos.data.length === 0, ativo: true },
    });
  };

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        O modelo diz o tamanho da etiqueta, como ela fica no papel (rolo da impressora de etiquetas
        ou folha A4 adesiva) e o que aparece nela. Depois de criar, imprima a página de teste e
        ajuste as margens até as etiquetas caírem no lugar.
      </Text>
      <Paper withBorder>
        <Table.ScrollContainer minWidth={560}>
          <Table verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Modelo</Table.Th>
                <Table.Th>Medidas</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {modelos.data.map((m) => (
                <Table.Tr key={m.id}>
                  <Table.Td>
                    <Group gap={6}>
                      <Text size="sm">{m.nome}</Text>
                      {m.padrao && <Badge size="xs">padrão</Badge>}
                      {!m.ativo && (
                        <Badge size="xs" color="gray">
                          desativado
                        </Badge>
                      )}
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{medidas(m)}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Group gap="xs" justify="flex-end" wrap="nowrap">
                      <Button
                        size="xs"
                        variant="default"
                        leftSection={<IconPrinter size={14} />}
                        onClick={() => setTeste(m)}
                      >
                        Página de teste
                      </Button>
                      <Button
                        size="xs"
                        variant="light"
                        leftSection={<IconEdit size={14} />}
                        onClick={() => setEditando({ id: m.id, rascunho: { ...m } })}
                      >
                        Editar
                      </Button>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        {modelos.data.length === 0 && (
          <Text c="dimmed" ta="center" py="lg">
            Nenhum modelo ainda.
          </Text>
        )}
      </Paper>
      <Group align="flex-end" gap="sm">
        <Select
          label="Começar de um modelo pronto"
          data={MODELOS_PRONTOS.map((m) => m.nome)}
          value={pronto ?? MODELOS_PRONTOS[0]!.nome}
          onChange={setPronto}
          allowDeselect={false}
          w={340}
        />
        <Button leftSection={<IconPlus size={16} />} onClick={novo}>
          Novo modelo
        </Button>
      </Group>

      {editando && (
        <Editor id={editando.id} inicial={editando.rascunho} aoFechar={() => setEditando(null)} />
      )}
      {teste && (
        <AreaImpressao
          modelo={teste}
          paginas={paginar(
            teste,
            Array.from({ length: capacidadePagina(teste) }, () => null),
          )}
          aoTerminar={() => setTeste(null)}
        />
      )}
    </Stack>
  );
}

function Editor({
  id,
  inicial,
  aoFechar,
}: {
  id: string | null;
  inicial: Rascunho;
  aoFechar: () => void;
}) {
  const [r, setR] = useState<Rascunho>(inicial);
  const mudar = (m: Partial<Rascunho>) => setR((x) => ({ ...x, ...m }));
  const validacao = criarModeloEtiquetaSchema.safeParse(r);
  const erro = validacao.success ? null : validacao.error.issues[0]!.message;
  const salvar = useMutacao(
    (dados: Rascunho) =>
      id
        ? api<ModeloEtiquetaDto>(`/etiquetas/modelos/${id}`, { metodo: 'PATCH', corpo: dados })
        : api<ModeloEtiquetaDto>('/etiquetas/modelos', {
            metodo: 'POST',
            corpo: { ...dados, ativo: undefined },
          }),
    {
      invalidar: [['etiquetas', 'modelos']],
      sucesso: id ? 'Modelo alterado.' : 'Modelo criado.',
      aoConcluir: aoFechar,
    },
  );

  const mudarFormato = (formato: FormatoEtiqueta) => {
    if (formato === r.formato) return;
    if (formato === 'ROLO') {
      mudar({
        formato,
        linhas: null,
        margemSuperiorMm: 0,
        espacoVerticalMm: 0,
        margemEsquerdaMm: r.colunas > 1 ? 1 : 0,
        dpi: 203,
      });
    } else {
      const base = { ...r, formato, linhas: 10 };
      mudar({ formato, linhas: 10, dpi: 600, ...margensCentralizadas(base) });
    }
  };

  const mm = (rotulo: string, campo: keyof Rascunho, ajuda?: string) => (
    <NumberInput
      label={rotulo}
      description={ajuda}
      suffix=" mm"
      decimalScale={1}
      decimalSeparator=","
      min={0}
      step={0.5}
      value={r[campo] as number}
      onChange={(v) => mudar({ [campo]: Number(v) || 0 } as Partial<Rascunho>)}
    />
  );
  const pagina = tamanhoPagina(r);

  return (
    <Modal opened onClose={aoFechar} title={id ? 'Editar modelo' : 'Novo modelo'} size="xl">
      <Stack>
        <TextInput
          label="Nome"
          value={r.nome}
          onChange={(e) => mudar({ nome: e.currentTarget.value })}
          maxLength={60}
        />
        <SegmentedControl
          value={r.formato}
          onChange={(v) => mudarFormato(v as FormatoEtiqueta)}
          data={FORMATOS_ETIQUETA.map((f) => ({ value: f, label: ROTULOS_FORMATO_ETIQUETA[f] }))}
        />
        <SimpleGrid cols={{ base: 2, sm: 4 }}>
          {mm('Largura', 'larguraMm')}
          {mm('Altura', 'alturaMm')}
          <NumberInput
            label="Colunas"
            min={1}
            max={8}
            allowDecimal={false}
            value={r.colunas}
            onChange={(v) => mudar({ colunas: Number(v) || 1 })}
          />
          {r.formato === 'FOLHA' ? (
            <NumberInput
              label="Linhas"
              min={1}
              max={30}
              allowDecimal={false}
              value={r.linhas ?? 1}
              onChange={(v) => mudar({ linhas: Number(v) || 1 })}
            />
          ) : (
            <div />
          )}
          {mm('Espaço entre colunas', 'espacoHorizontalMm')}
          {r.formato === 'FOLHA' && mm('Espaço entre linhas', 'espacoVerticalMm')}
          {r.formato === 'FOLHA' && mm('Margem de cima', 'margemSuperiorMm')}
          {mm(
            r.formato === 'FOLHA' ? 'Margem da esquerda' : 'Borda do papel',
            'margemEsquerdaMm',
            r.formato === 'ROLO' ? 'Sobra do papel de cada lado' : undefined,
          )}
        </SimpleGrid>
        <Group justify="space-between" align="flex-end">
          <Select
            label="Impressora"
            data={RESOLUCOES_ETIQUETA.map((d) => ({ value: String(d), label: ROTULOS_DPI[d]! }))}
            value={String(r.dpi)}
            onChange={(v) => v && mudar({ dpi: Number(v) as Rascunho['dpi'] })}
            allowDeselect={false}
            w={300}
          />
          {r.formato === 'FOLHA' && (
            <Button variant="default" size="xs" onClick={() => mudar(margensCentralizadas(r))}>
              Centralizar na folha
            </Button>
          )}
        </Group>
        <div>
          <Text size="sm" fw={500} mb={4}>
            O que aparece na etiqueta
          </Text>
          <Group>
            {CAMPOS_ETIQUETA.map((c) => (
              <Checkbox
                key={c}
                label={ROTULOS_CAMPO_ETIQUETA[c]}
                checked={r.conteudo[c]}
                onChange={(e) =>
                  mudar({ conteudo: { ...r.conteudo, [c]: e.currentTarget.checked } })
                }
              />
            ))}
          </Group>
        </div>
        <Group>
          <Switch
            label="Modelo padrão"
            checked={r.padrao}
            onChange={(e) => mudar({ padrao: e.currentTarget.checked })}
          />
          {id && (
            <Switch
              label="Ativo"
              checked={r.ativo}
              onChange={(e) => mudar({ ativo: e.currentTarget.checked })}
            />
          )}
        </Group>

        <Group align="flex-start" gap="xl">
          <Stack gap="xs">
            <Text size="sm" fw={500}>
              Etiqueta
            </Text>
            <div
              style={{
                boxShadow: '0 0 0 1px var(--mantine-color-default-border)',
                width: 'fit-content',
              }}
            >
              {validacao.success && <Etiqueta modelo={r} dados={ETIQUETA_EXEMPLO} />}
            </div>
          </Stack>
          <Text size="sm" c="dimmed" maw={300}>
            Página: {pagina.larguraMm.toLocaleString('pt-BR')} ×{' '}
            {pagina.alturaMm.toLocaleString('pt-BR')} mm, {capacidadePagina(r)}{' '}
            {capacidadePagina(r) === 1 ? 'etiqueta' : 'etiquetas'} por{' '}
            {r.formato === 'FOLHA' ? 'folha' : 'linha'}.
          </Text>
        </Group>
        {validacao.success && capacidadePagina(r) > 1 && (
          <Previa
            modelo={r}
            etiquetas={Array.from({ length: capacidadePagina(r) }, () => ETIQUETA_EXEMPLO)}
          />
        )}

        {erro && (
          <Text size="sm" c="red">
            {erro}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={aoFechar}>
            Voltar
          </Button>
          <Button
            disabled={erro !== null}
            loading={salvar.isPending}
            onClick={() => salvar.mutate(r)}
          >
            Salvar
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
