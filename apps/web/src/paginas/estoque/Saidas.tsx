import {
  formatarPreco,
  MOTIVOS_SAIDA,
  type MotivoSaida,
  type Pagina,
  ROTULOS_MOTIVO_SAIDA,
  type SaidaDto,
  type SaidaResumoDto,
} from '@loja/shared';
import {
  Alert,
  Anchor,
  Button,
  Group,
  Loader,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Textarea,
  Title,
} from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useFornecedoresOpcoes } from '../../api/cadastros';
import { api, mensagemDeErro } from '../../api/cliente';
import { CONSULTAS_ESTOQUE, dataHora } from '../../api/estoque';
import { avisarErro, avisarSucesso } from '../../componentes/avisos';
import { ModalCancelar, SeloStatus, useAutorizacaoNegativo } from '../../componentes/documentos';
import { ExigeLoja } from '../../componentes/ExigeLoja';
import { Paginacao } from '../../componentes/Paginacao';
import { SeletorItem } from '../../componentes/SeletorItem';
import { usePode } from '../../sessao/sessao';
import { Campo } from './Entradas';
import { adicionarItem, erroNosItens, ItensDocumento, type LinhaItem } from './ItensDocumento';

const POR_PAGINA = 30;
const OPCOES_MOTIVO = MOTIVOS_SAIDA.map((m) => ({ value: m, label: ROTULOS_MOTIVO_SAIDA[m] }));

export function Saidas() {
  const navegar = useNavigate();
  const pode = usePode('estoque.movimentar');
  const [pagina, setPagina] = useState(1);
  const [motivo, setMotivo] = useState<MotivoSaida | null>(null);
  const consulta = useQuery({
    queryKey: ['saidas', pagina, motivo],
    queryFn: () =>
      api<Pagina<SaidaResumoDto>>('/saidas', {
        consulta: { pagina, porPagina: POR_PAGINA, motivo },
      }),
    placeholderData: keepPreviousData,
  });
  return (
    <ExigeLoja>
      <Stack>
        <Group justify="space-between">
          <Title order={2}>Saídas</Title>
          {pode && (
            <Button component={Link} to="/estoque/saidas/nova" leftSection={<IconPlus size={16} />}>
              Nova saída
            </Button>
          )}
        </Group>
        <Text c="dimmed" size="sm">
          Baixas que não são venda: avaria, perda, uso interno, brinde, devolução ao fornecedor.
        </Text>
        <Select
          w={260}
          placeholder="Todos os motivos"
          clearable
          data={OPCOES_MOTIVO}
          value={motivo}
          onChange={(v) => {
            setMotivo(v as MotivoSaida | null);
            setPagina(1);
          }}
        />
        {consulta.isError ? (
          <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>
        ) : (
          <Paper withBorder>
            <Table.ScrollContainer minWidth={640}>
              <Table highlightOnHover verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Nº</Table.Th>
                    <Table.Th>Data</Table.Th>
                    <Table.Th>Motivo</Table.Th>
                    <Table.Th ta="right">Itens</Table.Th>
                    <Table.Th>Situação</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {consulta.data?.itens.map((s) => (
                    <Table.Tr
                      key={s.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => navegar(`/estoque/saidas/${s.id}`)}
                    >
                      <Table.Td>{s.numero}</Table.Td>
                      <Table.Td>
                        <Text size="sm">{dataHora(s.criadoEm)}</Text>
                        <Text size="xs" c="dimmed">
                          {s.criadoPor.nome}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        {ROTULOS_MOTIVO_SAIDA[s.motivo]}
                        {s.fornecedor && (
                          <Text size="xs" c="dimmed">
                            {s.fornecedor.nome}
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td ta="right">
                        {s.quantidadeItens} · {s.quantidadeUnidades} un.
                      </Table.Td>
                      <Table.Td>
                        <SeloStatus status={s.status} />
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            {consulta.isPending && <Loader m="md" size="sm" />}
            {consulta.data?.total === 0 && (
              <Text c="dimmed" ta="center" py="xl">
                Nenhuma saída registrada.
              </Text>
            )}
          </Paper>
        )}
        {consulta.data && (
          <Paginacao
            total={consulta.data.total}
            pagina={pagina}
            porPagina={POR_PAGINA}
            aoMudar={setPagina}
          />
        )}
      </Stack>
    </ExigeLoja>
  );
}

export function SaidaNova() {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const fornecedores = useFornecedoresOpcoes();
  const [motivo, setMotivo] = useState<MotivoSaida | null>(null);
  const [fornecedorId, setFornecedorId] = useState<string | null>(null);
  const [observacao, setObservacao] = useState('');
  const [linhas, setLinhas] = useState<LinhaItem[]>([]);
  const devolucao = motivo === 'DEVOLUCAO_FORNECEDOR';

  const envio = useAutorizacaoNegativo(
    (autorizarNegativo) =>
      api<SaidaDto>('/saidas', {
        metodo: 'POST',
        corpo: {
          motivo,
          fornecedorId: devolucao ? fornecedorId : null,
          observacao,
          autorizarNegativo,
          itens: linhas.map((l) => ({ variacaoId: l.item.id, quantidade: l.quantidade })),
        },
      }),
    async (saida) => {
      await Promise.all(
        CONSULTAS_ESTOQUE.map((queryKey) => cliente.invalidateQueries({ queryKey })),
      );
      avisarSucesso(`Saída ${saida.numero} registrada.`);
      navegar(`/estoque/saidas/${saida.id}`);
    },
  );
  const salvar = () => {
    if (!motivo) return avisarErro(new Error('Escolha o motivo da saída.'));
    if (devolucao && !fornecedorId) {
      return avisarErro(new Error('Escolha o fornecedor que vai receber a devolução.'));
    }
    const erro = erroNosItens(linhas, false);
    if (erro) return avisarErro(new Error(erro));
    void envio.executar();
  };

  return (
    <ExigeLoja>
      <Stack>
        <Anchor component={Link} to="/estoque/saidas" size="sm">
          ← Saídas
        </Anchor>
        <Title order={2}>Nova saída</Title>
        <Paper withBorder p="md">
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <Select
              label="Motivo"
              placeholder="Escolha"
              data={OPCOES_MOTIVO}
              value={motivo}
              onChange={(v) => setMotivo(v as MotivoSaida | null)}
              allowDeselect={false}
            />
            {devolucao && (
              <Select
                label="Fornecedor"
                placeholder="Para quem volta a mercadoria"
                searchable
                data={(fornecedores.data?.itens ?? []).map((f) => ({
                  value: f.id,
                  label: f.nomeFantasia ?? f.razaoSocial,
                }))}
                value={fornecedorId}
                onChange={setFornecedorId}
              />
            )}
          </SimpleGrid>
        </Paper>
        <Paper withBorder p="md">
          <Stack>
            <SeletorItem
              rotulo="Adicionar item"
              aoEscolher={(item) => setLinhas((atual) => adicionarItem(atual, item))}
            />
            <ItensDocumento linhas={linhas} aoMudar={setLinhas} avisarSaldo />
          </Stack>
        </Paper>
        <Textarea
          label="Observação"
          placeholder="Ex.: tela trincada na vitrine"
          maxLength={500}
          autosize
          minRows={2}
          value={observacao}
          onChange={(e) => setObservacao(e.currentTarget.value)}
        />
        <Group justify="flex-end">
          <Button variant="default" component={Link} to="/estoque/saidas">
            Descartar
          </Button>
          <Button disabled={linhas.length === 0} loading={envio.enviando} onClick={salvar}>
            Confirmar saída
          </Button>
        </Group>
      </Stack>
      {envio.modal}
    </ExigeLoja>
  );
}

export function SaidaDetalhe() {
  const { id } = useParams<{ id: string }>();
  const cliente = useQueryClient();
  const pode = usePode('estoque.movimentar');
  const [cancelando, setCancelando] = useState(false);
  const motivo = useRef('');
  const consulta = useQuery({
    queryKey: ['saidas', 'detalhe', id],
    queryFn: () => api<SaidaDto>(`/saidas/${id}`),
  });
  const cancelamento = useAutorizacaoNegativo(
    () =>
      api<SaidaDto>(`/saidas/${id}/cancelar`, {
        metodo: 'POST',
        corpo: { motivo: motivo.current },
      }),
    async (saida) => {
      setCancelando(false);
      await Promise.all(
        CONSULTAS_ESTOQUE.map((queryKey) => cliente.invalidateQueries({ queryKey })),
      );
      avisarSucesso(`Saída ${saida.numero} cancelada: os itens voltaram ao estoque.`);
    },
  );

  if (consulta.isPending) return <Loader />;
  if (consulta.isError) return <Alert color="red">{mensagemDeErro(consulta.error)}</Alert>;
  const s = consulta.data;
  const comCusto = s.itens.some((i) => i.custoUnitario !== null);
  return (
    <Stack>
      <Anchor component={Link} to="/estoque/saidas" size="sm">
        ← Saídas
      </Anchor>
      <Group justify="space-between">
        <Group gap="sm">
          <Title order={2}>Saída {s.numero}</Title>
          <SeloStatus status={s.status} />
        </Group>
        {pode && s.status === 'CONFIRMADA' && (
          <Button variant="default" color="red" onClick={() => setCancelando(true)}>
            Cancelar saída
          </Button>
        )}
      </Group>
      {s.cancelamento && (
        <Alert color="gray" title="Saída cancelada">
          Por {s.cancelamento.por.nome} em {dataHora(s.cancelamento.em)}: {s.cancelamento.motivo}
        </Alert>
      )}
      <Paper withBorder p="md">
        <SimpleGrid cols={{ base: 2, sm: 4 }}>
          <Campo rotulo="Motivo" valor={ROTULOS_MOTIVO_SAIDA[s.motivo]} />
          {s.fornecedor && <Campo rotulo="Fornecedor" valor={s.fornecedor.nome} />}
          <Campo rotulo="Registrada" valor={`${dataHora(s.criadoEm)} · ${s.criadoPor.nome}`} />
          {s.autorizadoPor && (
            <Campo rotulo="Saldo negativo autorizado por" valor={s.autorizadoPor.nome} />
          )}
        </SimpleGrid>
        {s.observacao && (
          <Text size="sm" mt="sm">
            {s.observacao}
          </Text>
        )}
      </Paper>
      <Paper withBorder>
        <Table.ScrollContainer minWidth={520}>
          <Table verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Item</Table.Th>
                <Table.Th ta="right">Quantidade</Table.Th>
                {comCusto && <Table.Th ta="right">Custo unitário</Table.Th>}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {s.itens.map((i) => (
                <Table.Tr key={i.id}>
                  <Table.Td>
                    <Anchor component={Link} to={`/produtos/${i.variacao.produtoId}`} size="sm">
                      {i.variacao.descricao}
                    </Anchor>
                    <Text size="xs" c="dimmed" ff="monospace">
                      {i.variacao.sku}
                    </Text>
                  </Table.Td>
                  <Table.Td ta="right">{i.quantidade}</Table.Td>
                  {comCusto && (
                    <Table.Td ta="right">
                      {i.custoUnitario === null ? '—' : formatarPreco(i.custoUnitario)}
                    </Table.Td>
                  )}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Paper>
      <ModalCancelar
        aberto={cancelando}
        titulo={`Cancelar saída ${s.numero}`}
        aviso="Os itens voltam ao estoque, pelo mesmo custo com que saíram. A saída fica no histórico como cancelada."
        aoFechar={() => setCancelando(false)}
        enviando={cancelamento.enviando}
        aoConfirmar={(m) => {
          motivo.current = m;
          void cancelamento.executar();
        }}
      />
      {cancelamento.modal}
    </Stack>
  );
}
