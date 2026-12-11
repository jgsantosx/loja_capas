import {
  type AcaoAutorizacao,
  type AutorizacaoDto,
  MINUTOS_AUTORIZACAO,
  ROTULOS_ACAO_AUTORIZACAO,
} from '@loja/shared';
import { Alert, Button, Group, Modal, PasswordInput, Stack, Text, TextInput } from '@mantine/core';
import { IconShieldCheck } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { api, ErroApi, mensagemDeErro } from '../api/cliente';
import { usePode } from '../sessao/sessao';
import { avisarErro } from './avisos';
import { type FaltaEstoque, faltasDoErro, ListaFaltas, negativoAutorizavel } from './documentos';

function juntar(a: AcaoAutorizacao[], b: AcaoAutorizacao[]): AcaoAutorizacao[] {
  return [...new Set([...a, ...b])];
}

/** "desconto acima do limite e saldo negativo" */
function listaAcoes(acoes: AcaoAutorizacao[]): string {
  const nomes = acoes.map((a) => ROTULOS_ACAO_AUTORIZACAO[a]);
  return nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : (nomes[0] ?? '');
}

/**
 * Um gerente digita e-mail e senha no caixa de quem está logado. A liberação vale para uma
 * operação, nos próximos minutos.
 */
export function ModalAutorizacao({
  acoes,
  motivo,
  faltas,
  aoFechar,
  aoAutorizar,
}: {
  acoes: AcaoAutorizacao[] | null;
  motivo: string | null;
  faltas?: FaltaEstoque[] | null;
  aoFechar: () => void;
  aoAutorizar: (a: AutorizacaoDto) => void;
}) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const fechar = () => {
    setSenha('');
    setErro(null);
    aoFechar();
  };
  const confirmar = async () => {
    if (!acoes) return;
    setEnviando(true);
    setErro(null);
    try {
      const a = await api<AutorizacaoDto>('/autorizacoes', {
        metodo: 'POST',
        corpo: { email, senha, acoes },
      });
      setSenha('');
      aoAutorizar(a);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal opened={acoes !== null} onClose={fechar} title="Autorização do gerente">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void confirmar();
        }}
      >
        <Stack>
          {motivo && <Text size="sm">{motivo}</Text>}
          {faltas && faltas.length > 0 && <ListaFaltas faltas={faltas} />}
          <Text size="sm" c="dimmed">
            Para liberar {listaAcoes(acoes ?? [])}, o gerente digita o e-mail e a senha dele. A
            liberação vale só para esta operação, por {MINUTOS_AUTORIZACAO} minutos, e fica
            registrada com o nome dele.
          </Text>
          <TextInput
            label="E-mail do gerente"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.currentTarget.value)}
            data-autofocus
            required
          />
          <PasswordInput
            label="Senha do gerente"
            autoComplete="off"
            value={senha}
            onChange={(e) => setSenha(e.currentTarget.value)}
            required
          />
          {erro && (
            <Alert color="red" p="xs">
              {erro}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={fechar}>
              Voltar
            </Button>
            <Button
              type="submit"
              color="orange"
              loading={enviando}
              leftSection={<IconShieldCheck size={16} />}
            >
              Autorizar
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export interface OpcoesAutorizadas {
  autorizarNegativo: boolean;
  autorizacaoId: string | null;
}

/**
 * Envia uma operação de venda que pode precisar de liberação. Se o servidor pedir autorização
 * (desconto acima do limite, cancelamento) ou recusar por falta de estoque, mostra a pergunta
 * certa — confirmação para quem pode liberar, autorização do gerente para quem não pode — e
 * reenvia. `aoErro` devolve `true` quando trata o erro sozinho.
 */
export function useOperacaoAutorizada<R>(
  enviar: (opcoes: OpcoesAutorizadas) => Promise<R>,
  aoConcluir: (r: R) => void,
  aoErro?: (e: unknown) => boolean,
) {
  const podeNegativo = usePode('estoque.autorizar_negativo');
  const [enviando, setEnviando] = useState(false);
  const [pedir, setPedir] = useState<{ acoes: AcaoAutorizacao[]; motivo: string } | null>(null);
  const [faltas, setFaltas] = useState<FaltaEstoque[] | null>(null);
  const opcoes = useRef<OpcoesAutorizadas>({ autorizarNegativo: false, autorizacaoId: null });
  // Ações já pedidas nesta tentativa: uma nova autorização precisa cobrir todas.
  const acumuladas = useRef<AcaoAutorizacao[]>([]);

  const tentar = async (o: OpcoesAutorizadas) => {
    opcoes.current = o;
    setEnviando(true);
    try {
      const r = await enviar(o);
      acumuladas.current = [];
      setPedir(null);
      setFaltas(null);
      aoConcluir(r);
    } catch (e) {
      if (e instanceof ErroApi && e.codigo === 'AUTORIZACAO_NECESSARIA') {
        const novas = (e.detalhes as { acoes?: AcaoAutorizacao[] } | undefined)?.acoes ?? [];
        acumuladas.current = juntar(acumuladas.current, novas);
        setPedir({ acoes: acumuladas.current, motivo: e.message });
        return;
      }
      const lista = faltasDoErro(e);
      if (lista && !o.autorizarNegativo && negativoAutorizavel(e)) {
        setFaltas(lista);
        if (podeNegativo) return; // confirmação simples (modal abaixo)
        acumuladas.current = juntar(acumuladas.current, ['ESTOQUE_NEGATIVO']);
        opcoes.current = { ...o, autorizarNegativo: true };
        setPedir({
          acoes: acumuladas.current,
          motivo: 'Estes itens vão ficar com saldo negativo:',
        });
        return;
      }
      acumuladas.current = [];
      setFaltas(null);
      if (!aoErro?.(e)) avisarErro(e);
    } finally {
      setEnviando(false);
    }
  };

  const modais = (
    <>
      <ModalAutorizacao
        acoes={pedir?.acoes ?? null}
        motivo={pedir?.motivo ?? null}
        faltas={faltas}
        aoFechar={() => {
          setPedir(null);
          setFaltas(null);
        }}
        aoAutorizar={(a) => {
          setPedir(null);
          void tentar({
            autorizarNegativo:
              opcoes.current.autorizarNegativo || a.acoes.includes('ESTOQUE_NEGATIVO'),
            autorizacaoId: a.id,
          });
        }}
      />
      <Modal
        opened={faltas !== null && pedir === null && podeNegativo}
        onClose={() => setFaltas(null)}
        title="Estoque insuficiente"
      >
        <Stack>
          <Text size="sm">Estes itens vão ficar com saldo negativo:</Text>
          <ListaFaltas faltas={faltas ?? []} />
          <Text size="sm" c="dimmed">
            Isso acontece quando a mercadoria chegou e não teve entrada no sistema. A liberação fica
            registrada com o seu nome.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setFaltas(null)}>
              Voltar
            </Button>
            <Button
              color="orange"
              loading={enviando}
              onClick={() => void tentar({ ...opcoes.current, autorizarNegativo: true })}
            >
              Liberar saldo negativo
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );

  return {
    executar: () => {
      acumuladas.current = [];
      return tentar({ autorizarNegativo: false, autorizacaoId: null });
    },
    enviando,
    modais,
  };
}
