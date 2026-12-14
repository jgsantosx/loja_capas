import {
  capacidadePagina,
  type CodigosInternosDto,
  type DadosEtiquetaDto,
  ETIQUETAS_MAXIMAS_IMPRESSAO,
  formatarPreco,
  type ImpressaoEtiquetasDto,
  type ListaPendentesDto,
  QUANTIDADE_MAXIMA_POR_ITEM,
  ROTULOS_SITUACAO_PENDENTE,
  type SituacaoPendente,
  SITUACOES_PENDENTE,
  tamanhoPagina,
} from '@loja/shared';
import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Box,
  Button,
  Checkbox,
  Group,
  Loader,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Tabs,
  Text,
  Title,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconPrinter, IconTrash, IconX } from '@tabler/icons-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useCategorias } from '../../api/cadastros';
import { api, mensagemDeErro } from '../../api/cliente';
import { dataHora } from '../../api/estoque';
import {
  type LinhaFila,
  somarNaFila,
  useFila,
  useMandarParaEtiquetas,
  useModelosEtiqueta,
} from '../../api/etiquetas';
import { avisarErro, avisarSucesso } from '../../componentes/avisos';
import { ExigeLoja } from '../../componentes/ExigeLoja';
import { Paginacao } from '../../componentes/Paginacao';
import { SeletorItem } from '../../componentes/SeletorItem';
import { usePode, useSessaoAtiva } from '../../sessao/sessao';
import { AreaImpressao, expandir, paginar, Previa } from './desenho';
import { Modelos } from './Modelos';

const ABAS = ['imprimir', 'pendentes', 'modelos'] as const;
type Aba = (typeof ABAS)[number];

export function Etiquetas() {
  const podeModelos = usePode('cadastros.gerenciar');
  const [busca, setBusca] = useSearchParams();
  const escolhida = ABAS.find((a) => a === busca.get('aba')) ?? 'imprimir';
  const aba: Aba = escolhida === 'modelos' && !podeModelos ? 'imprimir' : escolhida;
  return (
    <ExigeLoja>
      <Stack>
        <Title order={2}>Etiquetas</Title>
        <Tabs
          value={aba}
          onChange={(v) => setBusca(v && v !== 'imprimir' ? { aba: v } : {}, { replace: true })}
          keepMounted={false}
        >
          <Tabs.List mb="md">
            <Tabs.Tab value="imprimir">Imprimir</Tabs.Tab>
            <Tabs.Tab value="pendentes">Pendentes</Tabs.Tab>
            {podeModelos && <Tabs.Tab value="modelos">Modelos</Tabs.Tab>}
          </Tabs.List>
          <Tabs.Panel value="imprimir">
            <Imprimir />
          </Tabs.Panel>
          <Tabs.Panel value="pendentes">
            <Pendentes />
          </Tabs.Panel>
          {podeModelos && (
            <Tabs.Panel value="modelos">
              <Modelos />
            </Tabs.Panel>
          )}
        </Tabs>
      </Stack>
    </ExigeLoja>
  );
}

/* ── Imprimir ──────────────────────────────────────────────────────────── */

function Imprimir() {
  const sessao = useSessaoAtiva();
  const cliente = useQueryClient();
  const podeGerar = usePode('cadastros.gerenciar');
  const celular = useMediaQuery('(max-width: 48em)');
  const [fila, setFila] = useFila(sessao.usuario.id, sessao.lojaAtiva!.id);
  const modelos = useModelosEtiqueta();
  const ativos = (modelos.data ?? []).filter((m) => m.ativo);
  const [modeloId, setModeloId] = useState<string | null>(null);
  const modelo = ativos.find((m) => m.id === modeloId) ?? ativos.find((m) => m.padrao) ?? ativos[0];
  const [inicio, setInicio] = useState(1);
  const [imprimindo, setImprimindo] = useState<ImpressaoEtiquetasDto | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [ultima, setUltima] = useState<ImpressaoEtiquetasDto | null>(null);

  const ids = fila.map((l) => l.variacaoId);
  const dados = useQuery({
    queryKey: ['etiquetas', 'dados', ids],
    queryFn: () =>
      api<DadosEtiquetaDto[]>('/etiquetas/dados', { metodo: 'POST', corpo: { variacaoIds: ids } }),
    enabled: ids.length > 0,
    placeholderData: keepPreviousData,
  });
  const porId = new Map((dados.data ?? []).map((d) => [d.variacaoId, d]));
  const linhas = fila
    .map((l) => ({ ...l, dados: porId.get(l.variacaoId) }))
    .filter((l): l is LinhaFila & { dados: DadosEtiquetaDto } => l.dados !== undefined);
  const total = fila.reduce((a, l) => a + l.quantidade, 0);
  const semCodigo = linhas.filter((l) => l.dados.codigoBarras === null);
  const inativos = linhas.filter((l) => !l.dados.ativo);
  const capacidade = modelo ? capacidadePagina(modelo) : 1;
  const inicioValido = modelo?.formato === 'FOLHA' ? Math.min(Math.max(1, inicio), capacidade) : 1;
  const paginas = Math.ceil((total + inicioValido - 1) / capacidade);

  const alterar = (variacaoId: string, quantidade: number) =>
    setFila((f) => f.map((l) => (l.variacaoId === variacaoId ? { ...l, quantidade } : l)));

  const problema = !modelo
    ? 'Cadastre um modelo de etiqueta.'
    : fila.length === 0
      ? 'Leia o código ou busque os itens.'
      : total > ETIQUETAS_MAXIMAS_IMPRESSAO
        ? `No máximo ${ETIQUETAS_MAXIMAS_IMPRESSAO} etiquetas por vez.`
        : fila.some((l) => !(l.quantidade >= 1))
          ? 'Informe a quantidade de cada item.'
          : inativos.length > 0
            ? 'Tire da lista os itens desativados.'
            : null;

  const imprimir = async () => {
    if (!modelo) return;
    setEnviando(true);
    try {
      const r = await api<ImpressaoEtiquetasDto>('/etiquetas/impressoes', {
        metodo: 'POST',
        corpo: { modeloId: modelo.id, itens: fila },
      });
      setImprimindo(r);
      void cliente.invalidateQueries({ queryKey: ['etiquetas', 'pendentes'] });
    } catch (e) {
      avisarErro(e);
    } finally {
      setEnviando(false);
    }
  };

  const gerarCodigos = async () => {
    setGerando(true);
    try {
      const r = await api<CodigosInternosDto>('/etiquetas/codigos-internos', {
        metodo: 'POST',
        corpo: { variacaoIds: semCodigo.map((l) => l.variacaoId) },
      });
      await cliente.invalidateQueries({ queryKey: ['etiquetas', 'dados'] });
      void cliente.invalidateQueries({ queryKey: ['catalogo'] });
      void cliente.invalidateQueries({ queryKey: ['produto'] });
      avisarSucesso(
        r.gerados === 1 ? '1 código interno gerado.' : `${r.gerados} códigos internos gerados.`,
      );
    } catch (e) {
      avisarErro(e);
    } finally {
      setGerando(false);
    }
  };

  const tirar = (variacaoId: string) =>
    setFila((f) => f.filter((x) => x.variacaoId !== variacaoId));

  if (modelos.isPending) return <Loader />;
  if (modelos.isError) return <Alert color="red">{mensagemDeErro(modelos.error)}</Alert>;

  return (
    <Stack>
      {!modelo && (
        <Alert color="yellow" title="Nenhum modelo de etiqueta">
          <AvisoSemModelo podeGerar={podeGerar} />
        </Alert>
      )}
      {ultima && (
        <Alert color="green" withCloseButton onClose={() => setUltima(null)}>
          <Group justify="space-between">
            <Text size="sm">
              {ultima.totalEtiquetas === 1
                ? '1 etiqueta enviada'
                : `${ultima.totalEtiquetas} etiquetas enviadas`}{' '}
              para a impressora às {dataHora(ultima.criadoEm).split(', ')[1]}.
            </Text>
            <Button
              size="xs"
              variant="light"
              onClick={() => {
                setFila([]);
                setUltima(null);
              }}
            >
              Limpar a lista
            </Button>
          </Group>
        </Alert>
      )}

      <Paper withBorder p="md">
        <Stack>
          <Group align="flex-start" gap="sm">
            <Select
              label="Modelo"
              data={ativos.map((m) => ({ value: m.id, label: m.nome }))}
              value={modelo?.id ?? null}
              onChange={setModeloId}
              allowDeselect={false}
              w={celular ? '100%' : 380}
              disabled={!modelo}
            />
            {modelo?.formato === 'FOLHA' && (
              <NumberInput
                label="Começar na etiqueta nº"
                description={`Folha já usada: a primeira posição livre (1 a ${capacidade})`}
                inputWrapperOrder={['label', 'input', 'description']}
                min={1}
                max={capacidade}
                allowDecimal={false}
                value={inicio}
                onChange={(v) => setInicio(Number(v) || 1)}
                w={200}
              />
            )}
          </Group>
          <SeletorItem
            rotulo="Adicionar item"
            autoFocus
            aoEscolher={(item) =>
              setFila((f) => somarNaFila(f, [{ variacaoId: item.id, quantidade: 1 }]))
            }
          />
        </Stack>
      </Paper>

      {fila.length > 0 && (
        <Paper withBorder>
          {dados.isError && <Alert color="red">{mensagemDeErro(dados.error)}</Alert>}
          {celular ? (
            <Stack gap={0}>
              {linhas.map((l) => (
                <Stack
                  key={l.variacaoId}
                  gap={6}
                  p="sm"
                  style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
                >
                  <DescricaoLinha dados={l.dados} />
                  <Group justify="space-between" wrap="nowrap">
                    <Stack gap={0}>
                      <Text size="sm">{formatarPreco(l.dados.preco)}</Text>
                      <CodigoLinha codigo={l.dados.codigoBarras} />
                    </Stack>
                    <Group gap="xs" wrap="nowrap">
                      <Box w={96}>
                        <QuantidadeLinha
                          sku={l.dados.sku}
                          valor={l.quantidade}
                          aoMudar={(v) => alterar(l.variacaoId, v)}
                        />
                      </Box>
                      <TirarLinha sku={l.dados.sku} aoTirar={() => tirar(l.variacaoId)} />
                    </Group>
                  </Group>
                </Stack>
              ))}
            </Stack>
          ) : (
            <Table.ScrollContainer minWidth={620}>
              <Table verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Item</Table.Th>
                    <Table.Th ta="right">Preço</Table.Th>
                    <Table.Th>Código de barras</Table.Th>
                    <Table.Th w={110}>Etiquetas</Table.Th>
                    <Table.Th w={40} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {linhas.map((l) => (
                    <Table.Tr key={l.variacaoId}>
                      <Table.Td>
                        <DescricaoLinha dados={l.dados} />
                      </Table.Td>
                      <Table.Td ta="right">{formatarPreco(l.dados.preco)}</Table.Td>
                      <Table.Td>
                        <CodigoLinha codigo={l.dados.codigoBarras} />
                      </Table.Td>
                      <Table.Td>
                        <QuantidadeLinha
                          sku={l.dados.sku}
                          valor={l.quantidade}
                          aoMudar={(v) => alterar(l.variacaoId, v)}
                        />
                      </Table.Td>
                      <Table.Td>
                        <TirarLinha sku={l.dados.sku} aoTirar={() => tirar(l.variacaoId)} />
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
          {dados.isPending && <Loader m="md" size="sm" />}
          {semCodigo.length > 0 && modelo?.conteudo.codigoBarras && (
            <Alert color="orange" m="md" mt={0}>
              <Group justify="space-between">
                <Text size="sm">
                  {semCodigo.length === 1
                    ? '1 item não tem código de barras próprio'
                    : `${semCodigo.length} itens não têm código de barras próprio`}{' '}
                  (sem código ou com o mesmo código em várias cores): a etiqueta sai sem barras.
                  {!podeGerar && ' Peça ao gerente para gerar os códigos internos.'}
                </Text>
                {podeGerar && (
                  <Button
                    size="xs"
                    variant="light"
                    loading={gerando}
                    onClick={() => void gerarCodigos()}
                  >
                    Gerar códigos internos
                  </Button>
                )}
              </Group>
            </Alert>
          )}
          <Group justify="space-between" p="md">
            <Button
              variant="subtle"
              color="red"
              size="xs"
              leftSection={<IconTrash size={14} />}
              onClick={() => setFila([])}
            >
              Limpar a lista
            </Button>
            <Group gap="md">
              <Text size="sm" c="dimmed" data-testid="resumo-etiquetas">
                {total === 1 ? '1 etiqueta' : `${total} etiquetas`}
                {modelo &&
                  ` · ${paginas} ${
                    modelo.formato === 'FOLHA'
                      ? paginas === 1
                        ? 'folha'
                        : 'folhas'
                      : paginas === 1
                        ? 'linha do rolo'
                        : 'linhas do rolo'
                  }`}
              </Text>
              <Button
                leftSection={<IconPrinter size={18} />}
                disabled={problema !== null}
                loading={enviando}
                onClick={() => void imprimir()}
              >
                Imprimir
              </Button>
            </Group>
          </Group>
          {problema && fila.length > 0 && (
            <Text size="sm" c="dimmed" ta="right" px="md" pb="md">
              {problema}
            </Text>
          )}
        </Paper>
      )}

      {modelo && linhas.length > 0 && (
        <Previa
          modelo={modelo}
          etiquetas={expandir(linhas.map((l) => ({ ...l.dados, quantidade: l.quantidade })))}
          inicio={inicioValido}
        />
      )}

      {modelo && (
        <Text size="xs" c="dimmed">
          Na janela de impressão: escolha a impressora, margens “Nenhuma”, escala 100% e desligue
          cabeçalhos e rodapés.{' '}
          {modelo.formato === 'ROLO'
            ? `Nas preferências da impressora de etiquetas, o tamanho do papel deve ser ${tamanhoPagina(modelo).larguraMm.toLocaleString('pt-BR')} × ${tamanhoPagina(modelo).alturaMm.toLocaleString('pt-BR')} mm${modelo.colunas > 1 ? ' (a linha inteira do rolo)' : ''}.`
            : 'Papel A4.'}
        </Text>
      )}

      {imprimindo && modelo && (
        <AreaImpressao
          modelo={modelo}
          paginas={paginar(modelo, expandir(imprimindo.itens), inicioValido)}
          aoTerminar={() => {
            setUltima(imprimindo);
            setImprimindo(null);
            setInicio(1);
          }}
        />
      )}
    </Stack>
  );
}

function DescricaoLinha({ dados }: { dados: DadosEtiquetaDto }) {
  return (
    <div>
      <Text size="sm">
        {dados.nome}
        {dados.detalhe && ` · ${dados.detalhe}`}
      </Text>
      <Group gap={6}>
        <Text size="xs" c="dimmed" ff="monospace">
          {dados.sku}
        </Text>
        {!dados.ativo && (
          <Badge size="xs" color="gray">
            desativado
          </Badge>
        )}
      </Group>
    </div>
  );
}

function CodigoLinha({ codigo }: { codigo: string | null }) {
  return codigo ? (
    <Text size="sm" ff="monospace">
      {codigo}
    </Text>
  ) : (
    <Text size="sm" c="orange">
      sem código próprio
    </Text>
  );
}

function QuantidadeLinha({
  sku,
  valor,
  aoMudar,
}: {
  sku: string;
  valor: number;
  aoMudar: (v: number) => void;
}) {
  return (
    <NumberInput
      aria-label={`Etiquetas de ${sku}`}
      min={1}
      max={QUANTIDADE_MAXIMA_POR_ITEM}
      allowDecimal={false}
      allowNegative={false}
      value={valor}
      onChange={(v) => aoMudar(Number(v) || 0)}
    />
  );
}

function TirarLinha({ sku, aoTirar }: { sku: string; aoTirar: () => void }) {
  return (
    <ActionIcon variant="subtle" color="red" aria-label={`Tirar ${sku}`} onClick={aoTirar}>
      <IconX size={16} />
    </ActionIcon>
  );
}

function AvisoSemModelo({ podeGerar }: { podeGerar: boolean }) {
  return podeGerar ? (
    <Text size="sm">
      Escolha o tamanho da etiqueta na aba{' '}
      <Anchor component={Link} to="/etiquetas?aba=modelos" size="sm">
        Modelos
      </Anchor>{' '}
      (há modelos prontos de rolo e de folha A4).
    </Text>
  ) : (
    <Text size="sm">Peça ao gerente para cadastrar o modelo de etiqueta da loja.</Text>
  );
}

/* ── Pendentes ─────────────────────────────────────────────────────────── */

const POR_PAGINA = 50;

function Pendentes() {
  const mandar = useMandarParaEtiquetas();
  const categorias = useCategorias();
  const celular = useMediaQuery('(max-width: 48em)');
  const [situacao, setSituacao] = useState<SituacaoPendente>('PRECO_ALTERADO');
  const [categoriaId, setCategoriaId] = useState<string | null>(null);
  const [pagina, setPagina] = useState(1);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const consulta = useQuery({
    queryKey: ['etiquetas', 'pendentes', situacao, categoriaId, pagina],
    queryFn: () =>
      api<ListaPendentesDto>('/etiquetas/pendentes', {
        consulta: { situacao, categoriaId, pagina, porPagina: POR_PAGINA },
      }),
    placeholderData: keepPreviousData,
  });
  const itens = consulta.data?.itens ?? [];
  const resumo = consulta.data?.resumo;
  const escolhidos = itens.filter((i) => marcados.has(i.variacaoId));

  const mudarFiltro = () => {
    setPagina(1);
    setMarcados(new Set());
  };

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        Itens com saldo nesta loja que pedem etiqueta: o preço mudou desde a última etiqueta
        impressa aqui, ou nunca tiveram etiqueta impressa aqui. Ao mandar para a lista, a quantidade
        é o saldo.
      </Text>
      <Group align="flex-end" gap="sm">
        <SegmentedControl
          value={situacao}
          onChange={(v) => {
            setSituacao(v as SituacaoPendente);
            mudarFiltro();
          }}
          orientation={celular ? 'vertical' : 'horizontal'}
          data={SITUACOES_PENDENTE.map((s) => ({
            value: s,
            label: `${ROTULOS_SITUACAO_PENDENTE[s]}${resumo ? ` (${resumo[s]})` : ''}`,
          }))}
        />
        <Select
          label="Categoria"
          placeholder="Todas"
          clearable
          w={200}
          data={(categorias.data ?? []).map((c) => ({ value: c.id, label: c.nome }))}
          value={categoriaId}
          onChange={(v) => {
            setCategoriaId(v);
            mudarFiltro();
          }}
        />
      </Group>
      {consulta.isError ? (
        <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>
      ) : (
        <Paper withBorder>
          <Table.ScrollContainer minWidth={celular ? 0 : 640}>
            <Table verticalSpacing="xs" highlightOnHover>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th w={40}>
                    <Checkbox
                      aria-label="Marcar todos desta página"
                      checked={itens.length > 0 && escolhidos.length === itens.length}
                      indeterminate={escolhidos.length > 0 && escolhidos.length < itens.length}
                      onChange={(e) =>
                        setMarcados(
                          e.currentTarget.checked
                            ? new Set(itens.map((i) => i.variacaoId))
                            : new Set(),
                        )
                      }
                    />
                  </Table.Th>
                  <Table.Th>Item</Table.Th>
                  {!celular && <Table.Th ta="right">Saldo</Table.Th>}
                  {!celular && <Table.Th ta="right">Preço</Table.Th>}
                  {!celular && situacao === 'PRECO_ALTERADO' && (
                    <Table.Th>Última etiqueta</Table.Th>
                  )}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {itens.map((i) => (
                  <Table.Tr key={i.variacaoId}>
                    <Table.Td>
                      <Checkbox
                        aria-label={`Marcar ${i.sku}`}
                        checked={marcados.has(i.variacaoId)}
                        onChange={(e) => {
                          const marcar = e.currentTarget.checked;
                          setMarcados((m) => {
                            const novo = new Set(m);
                            if (marcar) novo.add(i.variacaoId);
                            else novo.delete(i.variacaoId);
                            return novo;
                          });
                        }}
                      />
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">
                        {i.nome}
                        {i.detalhe && ` · ${i.detalhe}`}
                      </Text>
                      <Text size="xs" c="dimmed" ff="monospace">
                        {i.sku}
                      </Text>
                      {celular && (
                        <Text size="sm" mt={2}>
                          Saldo {i.saldo} · {formatarPreco(i.preco)}
                          {i.ultimaImpressao && (
                            <Text span size="xs" c="dimmed">
                              {' '}
                              (etiqueta: {formatarPreco(i.ultimaImpressao.preco)})
                            </Text>
                          )}
                        </Text>
                      )}
                    </Table.Td>
                    {!celular && <Table.Td ta="right">{i.saldo}</Table.Td>}
                    {!celular && <Table.Td ta="right">{formatarPreco(i.preco)}</Table.Td>}
                    {!celular && situacao === 'PRECO_ALTERADO' && (
                      <Table.Td>
                        {i.ultimaImpressao && (
                          <Text size="sm">
                            {formatarPreco(i.ultimaImpressao.preco)}{' '}
                            <Text span size="xs" c="dimmed">
                              em {dataHora(i.ultimaImpressao.em)}
                            </Text>
                          </Text>
                        )}
                      </Table.Td>
                    )}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          {consulta.isPending && <Loader m="md" size="sm" />}
          {consulta.data?.total === 0 && (
            <Text c="dimmed" ta="center" py="xl">
              Nada pendente.
            </Text>
          )}
        </Paper>
      )}
      {consulta.data && (
        <Group justify="space-between">
          <Paginacao
            total={consulta.data.total}
            pagina={pagina}
            porPagina={POR_PAGINA}
            aoMudar={(p) => {
              setPagina(p);
              setMarcados(new Set());
            }}
          />
          <Button
            leftSection={<IconPrinter size={16} />}
            disabled={escolhidos.length === 0}
            onClick={() =>
              mandar(
                escolhidos.map((i) => ({
                  variacaoId: i.variacaoId,
                  quantidade: Math.min(i.saldo, QUANTIDADE_MAXIMA_POR_ITEM),
                })),
              )
            }
          >
            Mandar {escolhidos.length > 0 ? escolhidos.length : ''} para a lista de impressão
          </Button>
        </Group>
      )}
    </Stack>
  );
}
