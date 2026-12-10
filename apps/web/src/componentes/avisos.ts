import { notifications } from '@mantine/notifications';
import { type QueryKey, useMutation, useQueryClient } from '@tanstack/react-query';
import { mensagemDeErro } from '../api/cliente';

export function avisarSucesso(mensagem: string) {
  notifications.show({ color: 'green', message: mensagem });
}

export function avisarErro(erro: unknown) {
  notifications.show({
    color: 'red',
    title: 'Não foi possível concluir',
    message: mensagemDeErro(erro),
    autoClose: 8000,
  });
}

/** Mutação com aviso de sucesso/erro e recarga das consultas afetadas. */
export function useMutacao<E, S>(
  fn: (entrada: E) => Promise<S>,
  opcoes: { invalidar?: QueryKey[]; sucesso?: string; aoConcluir?: (s: S) => void } = {},
) {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (resultado) => {
      await Promise.all(
        (opcoes.invalidar ?? []).map((queryKey) => cliente.invalidateQueries({ queryKey })),
      );
      if (opcoes.sucesso) avisarSucesso(opcoes.sucesso);
      opcoes.aoConcluir?.(resultado);
    },
    onError: avisarErro,
  });
}
