import {
  CAMPOS_IMPORTACAO,
  DESCRICAO_CAMPOS_IMPORTACAO,
  IMPORTACAO_MAXIMO_LINHAS,
  type LinhaImportadaDto,
  type ResultadoImportacaoDto,
  type SituacaoLinhaImportacao,
} from '@loja/shared';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Checkbox,
  FileInput,
  Group,
  List,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Stepper,
  Table,
  Text,
  Title,
} from '@mantine/core';
import { IconDownload, IconFileSpreadsheet } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, ErroApi } from '../../api/cliente';
import { CONSULTAS_ESTOQUE } from '../../api/estoque';
import { avisarErro } from '../../componentes/avisos';
import { ExigeLoja } from '../../componentes/ExigeLoja';
import { usePode, useSessaoAtiva } from '../../sessao/sessao';
import {
  faltaNoMapeamento,
  type Folha,
  lerArquivo,
  type Mapeamento,
  montarLinhas,
  nomeColuna,
  sugerirMapeamento,
} from './planilha';

const SITUACOES: Record<SituacaoLinhaImportacao, [string, string]> = {
  PRODUTO_NOVO: ['blue', 'produto novo'],
  VARIACAO_NOVA: ['cyan', 'item novo'],
  EXISTENTE: ['gray', 'já cadastrado'],
  ERRO: ['red', 'erro'],
};
const MAXIMO_NA_TELA = 300;
/** Marca de UTF-8 no início do CSV (o Excel precisa dela para ler acentos). */
const BOM = String.fromCharCode(0xfeff);

/** Modelo de planilha para quem ainda não tem uma organizada. */
function baixarModelo() {
  const linhas = [
    'Produto;Categoria;Tipo;Aparelhos;Cor;Complemento;SKU;Código de barras;Preço de venda;Custo;Quantidade',
    'Capinha Anti Impacto;Capinhas;Anti Impacto;iPhone 13;Preto;;;;49,90;18,50;10',
    'Capinha Anti Impacto;Capinhas;Anti Impacto;iPhone 13;Azul;;;;49,90;18,50;4',
    'Película Vidro 3D;Películas;Vidro 3D;Galaxy A15, Galaxy A25;;;;;29,90;6,00;25',
    'Cabo USB-C Reforçado;Cabos;Cabo Reforçado;USB-C;Branco;1 metro;;;39,90;12,00;8',
  ];
  // BOM para o Excel abrir em UTF-8 com acentos.
  const blob = new Blob([`${BOM}${linhas.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'modelo-importacao.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export function Importar() {
  const cliente = useQueryClient();
  const sessao = useSessaoAtiva();
  const podeCadastrar = usePode('cadastros.gerenciar');
  const podeMovimentar = usePode('estoque.movimentar');
  const [etapa, setEtapa] = useState(0);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [lendo, setLendo] = useState(false);
  const [folhas, setFolhas] = useState<Folha[]>([]);
  const [folhaIndice, setFolhaIndice] = useState(0);
  const [temCabecalho, setTemCabecalho] = useState(true);
  const [mapa, setMapa] = useState<Mapeamento>({});
  const [resultado, setResultado] = useState<ResultadoImportacaoDto | null>(null);
  const [enviando, setEnviando] = useState(false);

  const folha = folhas[folhaIndice];
  const cabecalho = folha?.linhas[0] ?? [];
  const colunas = Math.max(0, ...(folha?.linhas.slice(0, 50).map((l) => l.length) ?? [0]));
  const linhas = folha ? montarLinhas(folha, mapa, temCabecalho) : [];

  const escolherArquivo = async (f: File | null) => {
    setArquivo(f);
    setResultado(null);
    if (!f) return;
    setLendo(true);
    try {
      const lidas = await lerArquivo(f);
      if (lidas.every((l) => l.linhas.length === 0)) throw new Error('A planilha está vazia.');
      const indice = Math.max(
        0,
        lidas.findIndex((l) => l.linhas.length > 0),
      );
      setFolhas(lidas);
      setFolhaIndice(indice);
      setMapa(sugerirMapeamento(lidas[indice]!.linhas[0] ?? []));
      setEtapa(1);
    } catch (e) {
      setArquivo(null);
      avisarErro(
        e instanceof Error && e.name === 'InvalidInputError'
          ? new Error('Não foi possível ler o arquivo. Salve como .xlsx ou CSV e tente de novo.')
          : e,
      );
    } finally {
      setLendo(false);
    }
  };

  const enviar = async (aplicar: boolean) => {
    setEnviando(true);
    try {
      const r = await api<ResultadoImportacaoDto>(
        aplicar ? '/importacoes' : '/importacoes/simular',
        { metodo: 'POST', corpo: { arquivo: arquivo?.name.slice(0, 120), linhas } },
      );
      setResultado(r);
      if (aplicar) {
        await Promise.all(
          [...CONSULTAS_ESTOQUE, ['produtos']].map((queryKey) =>
            cliente.invalidateQueries({ queryKey }),
          ),
        );
      }
      setEtapa(aplicar ? 3 : 2);
    } catch (e) {
      // Erro achado só na hora de gravar (alguém mudou o cadastro entre a conferência e agora).
      if (e instanceof ErroApi && e.codigo === 'IMPORTACAO_COM_ERROS') {
        setResultado(e.detalhes as ResultadoImportacaoDto);
        setEtapa(2);
      }
      avisarErro(e);
    } finally {
      setEnviando(false);
    }
  };

  if (!podeCadastrar || !podeMovimentar) {
    return <Alert color="yellow">A importação é feita por gerente ou administrador.</Alert>;
  }

  return (
    <ExigeLoja>
      <Stack>
        <Title order={2}>Importar planilha</Title>
        <Text c="dimmed" size="sm">
          Cadastra os produtos que ainda não existem e define o estoque da loja{' '}
          <b>{sessao.lojaAtiva?.nome}</b> com as quantidades da planilha. Nada é gravado antes da
          conferência. Pode importar de novo depois: o que já existe não é duplicado.
        </Text>

        <Stepper
          active={etapa}
          onStepClick={(e) => e < etapa && etapa < 3 && setEtapa(e)}
          size="sm"
        >
          <Stepper.Step label="Arquivo" description="Excel ou CSV">
            <Paper withBorder p="md" mt="md">
              <Stack>
                <FileInput
                  label="Planilha"
                  placeholder="Escolha o arquivo (.xlsx ou .csv)"
                  accept=".xlsx,.csv,.txt,.xls"
                  leftSection={<IconFileSpreadsheet size={16} />}
                  value={arquivo}
                  onChange={(f) => void escolherArquivo(f)}
                  disabled={lendo}
                  clearable
                />
                <Text size="sm">
                  Uma linha por item (cada cor/aparelho é uma linha). Colunas úteis: produto,
                  categoria, tipo, aparelhos, cor, SKU, código de barras, preço de venda, custo e
                  quantidade. Categorias e cores precisam estar cadastradas.
                </Text>
                <Group>
                  <Button
                    variant="light"
                    leftSection={<IconDownload size={16} />}
                    onClick={baixarModelo}
                  >
                    Baixar planilha modelo
                  </Button>
                </Group>
              </Stack>
            </Paper>
          </Stepper.Step>

          <Stepper.Step label="Colunas" description="O que é cada coluna">
            {folha && (
              <Stack mt="md">
                <Group>
                  {folhas.length > 1 && (
                    <Select
                      label="Aba"
                      data={folhas.map((f, i) => ({ value: String(i), label: f.nome }))}
                      value={String(folhaIndice)}
                      onChange={(v) => {
                        const i = Number(v);
                        setFolhaIndice(i);
                        setMapa(sugerirMapeamento(folhas[i]!.linhas[0] ?? []));
                      }}
                      allowDeselect={false}
                    />
                  )}
                  <Checkbox
                    mt={folhas.length > 1 ? 'lg' : 0}
                    label="A primeira linha tem os títulos das colunas"
                    checked={temCabecalho}
                    onChange={(e) => setTemCabecalho(e.currentTarget.checked)}
                  />
                </Group>
                <Paper withBorder p="md">
                  <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>
                    {CAMPOS_IMPORTACAO.map((campo) => (
                      <Select
                        key={campo}
                        label={DESCRICAO_CAMPOS_IMPORTACAO[campo].rotulo}
                        description={DESCRICAO_CAMPOS_IMPORTACAO[campo].dica}
                        placeholder="Não usar"
                        clearable
                        data={Array.from({ length: colunas }, (_, i) => ({
                          value: String(i),
                          label: nomeColuna(i, temCabecalho ? cabecalho[i] : null),
                        }))}
                        value={mapa[campo] === undefined ? null : String(mapa[campo])}
                        onChange={(v) =>
                          setMapa((m) => ({ ...m, [campo]: v === null ? undefined : Number(v) }))
                        }
                      />
                    ))}
                  </SimpleGrid>
                </Paper>
                <Previa linhas={linhas.slice(0, 5)} mapa={mapa} />
                {linhas.length > IMPORTACAO_MAXIMO_LINHAS && (
                  <Alert color="red">
                    {linhas.length} linhas: o máximo é {IMPORTACAO_MAXIMO_LINHAS} por vez. Divida a
                    planilha em partes.
                  </Alert>
                )}
                <Group justify="space-between">
                  <Text size="sm" c="dimmed">
                    {linhas.length} linhas com dados
                  </Text>
                  <Button
                    loading={enviando}
                    disabled={linhas.length === 0 || linhas.length > IMPORTACAO_MAXIMO_LINHAS}
                    onClick={() => {
                      const falta = faltaNoMapeamento(mapa);
                      if (falta) return avisarErro(new Error(falta));
                      void enviar(false);
                    }}
                  >
                    Conferir
                  </Button>
                </Group>
              </Stack>
            )}
          </Stepper.Step>

          <Stepper.Step label="Conferência" description="Antes de gravar">
            {resultado && (
              <Conferencia
                resultado={resultado}
                enviando={enviando}
                aoImportar={() => void enviar(true)}
                aoTrocarArquivo={() => {
                  setArquivo(null);
                  setEtapa(0);
                }}
              />
            )}
          </Stepper.Step>

          <Stepper.Completed>
            {resultado && (
              <Stack mt="md">
                <Alert color="green" title="Importação concluída">
                  {resultado.resumo.produtosNovos} produtos e {resultado.resumo.variacoesNovas}{' '}
                  itens cadastrados; {resultado.resumo.saldosAlterados} saldos atualizados.
                </Alert>
                <Group>
                  {resultado.inventario && (
                    <Button
                      variant="light"
                      component={Link}
                      to={`/estoque/inventarios/${resultado.inventario.id}`}
                    >
                      Ver o inventário {resultado.inventario.numero} (diferenças aplicadas)
                    </Button>
                  )}
                  <Button component={Link} to="/">
                    Ir para a consulta
                  </Button>
                  <Button
                    variant="default"
                    onClick={() => {
                      setArquivo(null);
                      setResultado(null);
                      setEtapa(0);
                    }}
                  >
                    Importar outra planilha
                  </Button>
                </Group>
              </Stack>
            )}
          </Stepper.Completed>
        </Stepper>
      </Stack>
    </ExigeLoja>
  );
}

function Previa({ linhas, mapa }: { linhas: ReturnType<typeof montarLinhas>; mapa: Mapeamento }) {
  const campos = CAMPOS_IMPORTACAO.filter((c) => mapa[c] !== undefined);
  if (linhas.length === 0 || campos.length === 0) return null;
  return (
    <Paper withBorder>
      <Text size="sm" fw={500} p="sm" pb={0}>
        Prévia (primeiras linhas)
      </Text>
      <Table.ScrollContainer minWidth={600}>
        <Table verticalSpacing={4} fz="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Linha</Table.Th>
              {campos.map((c) => (
                <Table.Th key={c}>{DESCRICAO_CAMPOS_IMPORTACAO[c].rotulo}</Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {linhas.map((l) => (
              <Table.Tr key={l.linha}>
                <Table.Td>{l.linha}</Table.Td>
                {campos.map((c) => (
                  <Table.Td key={c}>{l[c] ?? ''}</Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Paper>
  );
}

function Numero({ rotulo, valor, cor }: { rotulo: string; valor: number; cor?: string }) {
  return (
    <Paper withBorder p="sm">
      <Text size="xs" c="dimmed">
        {rotulo}
      </Text>
      <Text size="xl" fw={700} c={cor}>
        {valor}
      </Text>
    </Paper>
  );
}

function Conferencia({
  resultado,
  enviando,
  aoImportar,
  aoTrocarArquivo,
}: {
  resultado: ResultadoImportacaoDto;
  enviando: boolean;
  aoImportar: () => void;
  aoTrocarArquivo: () => void;
}) {
  const { resumo } = resultado;
  const [filtro, setFiltro] = useState<'erros' | 'todas' | 'novos' | 'estoque'>(
    resumo.comErro > 0 ? 'erros' : 'todas',
  );
  const filtros: Record<typeof filtro, (l: LinhaImportadaDto) => boolean> = {
    erros: (l) => l.situacao === 'ERRO',
    todas: () => true,
    novos: (l) => l.situacao === 'PRODUTO_NOVO' || l.situacao === 'VARIACAO_NOVA',
    estoque: (l) => l.estoqueNovo !== null && l.estoqueNovo !== l.estoqueAtual,
  };
  const visiveis = resultado.linhas.filter(filtros[filtro]);
  return (
    <Stack mt="md">
      <SimpleGrid cols={{ base: 2, sm: 5 }}>
        <Numero rotulo="Produtos novos" valor={resumo.produtosNovos} />
        <Numero rotulo="Itens (SKUs) novos" valor={resumo.variacoesNovas} />
        <Numero rotulo="Já cadastrados" valor={resumo.existentes} />
        <Numero rotulo="Saldos que mudam" valor={resumo.saldosAlterados} />
        <Numero
          rotulo="Linhas com erro"
          valor={resumo.comErro}
          cor={resumo.comErro ? 'red' : 'green'}
        />
      </SimpleGrid>
      {resumo.comErro > 0 ? (
        <Alert color="red" title="Corrija a planilha antes de importar">
          <Stack gap="xs">
            <Text size="sm">
              {resumo.comErro} linhas têm problemas (lista abaixo). Corrija no arquivo, salve e
              envie de novo. Nada foi gravado.
            </Text>
            <Group>
              <Button size="xs" variant="white" color="red" onClick={aoTrocarArquivo}>
                Enviar o arquivo corrigido
              </Button>
            </Group>
          </Stack>
        </Alert>
      ) : (
        <Alert color="green" title="Tudo certo">
          <Group justify="space-between">
            <Text size="sm">Confira a lista e clique em Importar para gravar.</Text>
            <Button loading={enviando} onClick={aoImportar}>
              Importar
            </Button>
          </Group>
        </Alert>
      )}
      <SegmentedControl
        w="fit-content"
        value={filtro}
        onChange={(v) => setFiltro(v as typeof filtro)}
        data={[
          ...(resumo.comErro ? [{ value: 'erros', label: `Com erro (${resumo.comErro})` }] : []),
          { value: 'todas', label: 'Todas' },
          { value: 'novos', label: 'Novos' },
          { value: 'estoque', label: 'Estoque muda' },
        ]}
      />
      <Paper withBorder>
        <Table.ScrollContainer minWidth={760}>
          <Table verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Linha</Table.Th>
                <Table.Th>Situação</Table.Th>
                <Table.Th>Produto / SKU</Table.Th>
                <Table.Th ta="right">Estoque</Table.Th>
                <Table.Th>Problemas</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {visiveis.slice(0, MAXIMO_NA_TELA).map((l) => (
                <Table.Tr key={l.linha}>
                  <Table.Td>{l.linha}</Table.Td>
                  <Table.Td>
                    <Badge color={SITUACOES[l.situacao][0]} variant="light">
                      {SITUACOES[l.situacao][1]}
                    </Badge>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{l.produto ?? '—'}</Text>
                    {l.sku && (
                      <Text size="xs" c="dimmed" ff="monospace">
                        {l.sku}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td ta="right">
                    {l.estoqueNovo === null ? (
                      <Text size="xs" c="dimmed">
                        não muda
                      </Text>
                    ) : l.estoqueNovo === l.estoqueAtual ? (
                      l.estoqueNovo
                    ) : (
                      `${l.estoqueAtual} → ${l.estoqueNovo}`
                    )}
                  </Table.Td>
                  <Table.Td>
                    {l.erros.length > 0 && (
                      <List size="xs" c="red">
                        {l.erros.map((e) => (
                          <List.Item key={e}>{e}</List.Item>
                        ))}
                      </List>
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        {visiveis.length > MAXIMO_NA_TELA && (
          <Text size="xs" c="dimmed" p="sm">
            Mostrando {MAXIMO_NA_TELA} de {visiveis.length} linhas.
          </Text>
        )}
      </Paper>
      <Anchor size="sm" onClick={aoTrocarArquivo}>
        Escolher outro arquivo
      </Anchor>
    </Stack>
  );
}
