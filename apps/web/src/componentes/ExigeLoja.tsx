import { Alert } from '@mantine/core';
import type { ReactNode } from 'react';
import { useSessaoAtiva } from '../sessao/sessao';

/** Estoque é sempre de uma loja: sem loja escolhida, a tela pede para escolher. */
export function ExigeLoja({ children }: { children: ReactNode }) {
  const sessao = useSessaoAtiva();
  if (!sessao.lojaAtiva) {
    return (
      <Alert color="yellow" title="Escolha a loja">
        O estoque é separado por loja. Escolha no alto da tela em qual loja você está operando.
      </Alert>
    );
  }
  return children;
}
