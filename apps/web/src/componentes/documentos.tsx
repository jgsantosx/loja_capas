import type { StatusDocumento, StatusInventario, StatusVenda } from '@loja/shared';
import { Badge, Button, Checkbox, Group, List, Modal, Stack, Text, Textarea } from '@mantine/core';
import { useState } from 'react';
import { ErroApi } from '../api/cliente';
import { usePode } from '../sessao/sessao';
import { avisarErro } from './avisos';

type Status = StatusDocumento | StatusInventario | StatusVenda;

const CORES_STATUS: Record<Status, [string, string]> = {
  CONFIRMADA: ['green', 'confirmada'],
  FINALIZADA: ['green', 'finalizada'],
  CANCELADA: ['gray', 'cancelada'],
  ABERTO: ['blue', 'em contagem'],
  FINALIZADO: ['green', 'finalizado'],
  CANCELADO: ['gray', 'cancelado'],
};

export function SeloStatus({ status }: { status: Status }) {
  const [cor, texto] = CORES_STATUS[status];
  return (
    <Badge color={cor} variant="light">
      {texto}
    </Badge>
  );
}

/** Detalhes de ESTOQUE_INSUFICIENTE: itens que ficariam negativos. */
export interface FaltaEstoque {
  sku: string;
  saldo: number;
  quantidade: number;
}

export function faltasDoErro(erro: unknown): FaltaEstoque[] | null {
  if (!(erro instanceof ErroApi) || erro.codigo !== 'ESTOQUE_INSUFICIENTE') return null;
  return (erro.detalhes as { itens?: FaltaEstoque[] } | undefined)?.itens ?? [];
}

/** A empresa permite liberar saldo negativo? (configuração; o servidor diz no erro) */
export function negativoAutorizavel(erro: unknown): boolean {
  return (
    erro instanceof ErroApi &&
    (erro.detalhes as { autorizavel?: boolean } | undefined)?.autorizavel !== false
  );
}

/** Lista dos itens que ficariam negativos. */
export function ListaFaltas({ faltas }: { faltas: FaltaEstoque[] }) {
  return (
    <List size="sm">
      {faltas.map((f) => (
        <List.Item key={f.sku}>
          <Text span ff="monospace" size="sm">
            {f.sku}
          </Text>
          : há {f.saldo}, sai {f.quantidade} → fica {f.saldo - f.quantidade}
        </List.Item>
      ))}
    </List>
  );
}

/**
 * Envia uma operação que pode deixar saldo negativo. Se o servidor recusar por falta de
 * estoque e o usuário puder autorizar (gerente/admin), pergunta e reenvia com a autorização
 * (regra E4). Devolve o modal a ser colocado na tela.
 */
export function useAutorizacaoNegativo<R>(
  enviar: (autorizarNegativo: boolean) => Promise<R>,
  aoConcluir: (r: R) => void,
) {
  const podeAutorizar = usePode('estoque.autorizar_negativo');
  const [faltas, setFaltas] = useState<FaltaEstoque[] | null>(null);
  const [enviando, setEnviando] = useState(false);

  const executar = async (autorizar: boolean) => {
    setEnviando(true);
    try {
      const r = await enviar(autorizar);
      setFaltas(null);
      aoConcluir(r);
    } catch (e) {
      const lista = faltasDoErro(e);
      if (lista && podeAutorizar && !autorizar && negativoAutorizavel(e)) setFaltas(lista);
      else avisarErro(e);
    } finally {
      setEnviando(false);
    }
  };

  const modal = (
    <Modal opened={faltas !== null} onClose={() => setFaltas(null)} title="Estoque insuficiente">
      <Stack>
        <Text size="sm">Estes itens vão ficar com saldo negativo:</Text>
        <ListaFaltas faltas={faltas ?? []} />
        <Text size="sm" c="dimmed">
          Isso acontece quando a mercadoria foi vendida ou baixada antes de dar entrada no sistema.
          A autorização fica registrada com o seu nome.
        </Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={() => setFaltas(null)}>
            Voltar
          </Button>
          <Button color="orange" loading={enviando} onClick={() => void executar(true)}>
            Autorizar saldo negativo
          </Button>
        </Group>
      </Stack>
    </Modal>
  );

  return { executar: () => executar(false), enviando, modal };
}

/** Cancelamento de entrada/saída: pede o motivo (fica no histórico). */
export function ModalCancelar({
  aberto,
  titulo,
  aviso,
  aoFechar,
  aoConfirmar,
  enviando,
  rotuloBotao = 'Cancelar documento',
  exemplo = 'Ex.: nota lançada em duplicidade',
}: {
  aberto: boolean;
  titulo: string;
  aviso: string;
  aoFechar: () => void;
  aoConfirmar: (motivo: string) => void;
  enviando: boolean;
  rotuloBotao?: string;
  exemplo?: string;
}) {
  const [motivo, setMotivo] = useState('');
  const [ciente, setCiente] = useState(false);
  const valido = motivo.trim().length >= 3 && ciente;
  return (
    <Modal opened={aberto} onClose={aoFechar} title={titulo}>
      <Stack>
        <Text size="sm">{aviso}</Text>
        <Textarea
          label="Motivo"
          placeholder={exemplo}
          value={motivo}
          onChange={(e) => setMotivo(e.currentTarget.value)}
          maxLength={300}
          autosize
          minRows={2}
          data-autofocus
        />
        <Checkbox
          label="Entendo que o cancelamento não pode ser desfeito"
          checked={ciente}
          onChange={(e) => setCiente(e.currentTarget.checked)}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={aoFechar}>
            Voltar
          </Button>
          <Button
            color="red"
            disabled={!valido}
            loading={enviando}
            onClick={() => aoConfirmar(motivo.trim())}
          >
            {rotuloBotao}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
