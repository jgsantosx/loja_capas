import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import { createTheme, MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { ErroApi } from './api/cliente';
import { criarRotas } from './rotas';
import { CHAVE_SESSAO } from './sessao/sessao';

/** Sessão expirada em qualquer chamada: volta para a tela de login. */
function aoErrar(erro: unknown) {
  if (erro instanceof ErroApi && erro.status === 401) {
    cliente.setQueryData(CHAVE_SESSAO, null);
  }
}

const cliente: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: aoErrar }),
  mutationCache: new MutationCache({ onError: aoErrar }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      // Erros 4xx não melhoram tentando de novo.
      retry: (tentativas, erro) =>
        !(erro instanceof ErroApi && erro.status >= 400 && erro.status < 500) && tentativas < 2,
    },
  },
});

// Tema padrão do Mantine (identidade visual fica para depois — decisão 6).
const tema = createTheme({});

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <MantineProvider theme={tema}>
      <Notifications position="top-right" />
      <QueryClientProvider client={cliente}>
        <RouterProvider router={criarRotas()} />
      </QueryClientProvider>
    </MantineProvider>
  </StrictMode>,
);
