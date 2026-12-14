import { Alert, Button, Center, Loader, Stack, Text, Title } from '@mantine/core';
import { createBrowserRouter, isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { mensagemDeErro } from './api/cliente';
import { Shell } from './componentes/Shell';
import { Aparelhos } from './paginas/Aparelhos';
import { Catalogo } from './paginas/Catalogo';
import { Conferencia } from './paginas/estoque/Conferencia';
import { EntradaDetalhe, EntradaNova, Entradas } from './paginas/estoque/Entradas';
import { Importar } from './paginas/estoque/Importar';
import { MinimoMaximo } from './paginas/estoque/MinimoMaximo';
import { Reposicao } from './paginas/estoque/Reposicao';
import { InventarioDetalhe, Inventarios } from './paginas/estoque/Inventarios';
import { SaidaDetalhe, SaidaNova, Saidas } from './paginas/estoque/Saidas';
import { Categorias } from './paginas/Categorias';
import { Fornecedores } from './paginas/Fornecedores';
import { ListaSimples } from './paginas/ListaSimples';
import { Login } from './paginas/Login';
import { ProdutoDetalhe } from './paginas/ProdutoDetalhe';
import { ProdutoNovo } from './paginas/ProdutoNovo';
import { Relatorios } from './paginas/relatorios/Relatorios';
import { Produtos } from './paginas/Produtos';
import { DevolucaoDetalhe, Devolucoes, DevolverVenda } from './paginas/vendas/Devolucoes';
import { FormasPagamento } from './paginas/vendas/FormasPagamento';
import { Etiquetas } from './paginas/etiquetas/Etiquetas';
import { Vender } from './paginas/vendas/Vender';
import { VendaDetalhe, Vendas } from './paginas/vendas/Vendas';
import { useSessao } from './sessao/sessao';

/** Sem sessão: login. Com sessão: o sistema. */
function Raiz() {
  const sessao = useSessao();
  if (sessao.isPending) {
    return (
      <Center mih="100vh">
        <Loader />
      </Center>
    );
  }
  if (sessao.isError) {
    return (
      <Center mih="100vh">
        <Alert color="red" title="Não foi possível conectar">
          <Stack>
            <Text size="sm">{mensagemDeErro(sessao.error)}</Text>
            <Button size="xs" onClick={() => sessao.refetch()}>
              Tentar de novo
            </Button>
          </Stack>
        </Alert>
      </Center>
    );
  }
  return sessao.data ? <Shell /> : <Login />;
}

function Aviso({ titulo, texto }: { titulo: string; texto?: string }) {
  return (
    <Center mih="60vh">
      <Stack align="center">
        <Title order={3}>{titulo}</Title>
        {texto && <Text c="dimmed">{texto}</Text>}
        <Button component={Link} to="/">
          Voltar ao início
        </Button>
      </Stack>
    </Center>
  );
}

function ErroDaPagina() {
  const erro = useRouteError();
  return isRouteErrorResponse(erro) && erro.status === 404 ? (
    <Aviso titulo="Página não encontrada" />
  ) : (
    <Aviso titulo="Algo deu errado" texto={mensagemDeErro(erro)} />
  );
}

export function criarRotas() {
  return createBrowserRouter([
    {
      path: '/',
      element: <Raiz />,
      errorElement: <ErroDaPagina />,
      children: [
        {
          errorElement: <ErroDaPagina />,
          children: [
            { index: true, element: <Catalogo /> },
            { path: 'produtos', element: <Produtos /> },
            { path: 'produtos/novo', element: <ProdutoNovo /> },
            { path: 'produtos/:id', element: <ProdutoDetalhe /> },
            { path: 'vendas', element: <Vendas /> },
            { path: 'vendas/nova', element: <Vender /> },
            { path: 'vendas/:id', element: <VendaDetalhe /> },
            { path: 'vendas/:id/devolver', element: <DevolverVenda /> },
            { path: 'devolucoes', element: <Devolucoes /> },
            { path: 'devolucoes/:id', element: <DevolucaoDetalhe /> },
            { path: 'estoque/entradas', element: <Entradas /> },
            { path: 'estoque/entradas/nova', element: <EntradaNova /> },
            { path: 'estoque/entradas/:id', element: <EntradaDetalhe /> },
            { path: 'estoque/saidas', element: <Saidas /> },
            { path: 'estoque/saidas/nova', element: <SaidaNova /> },
            { path: 'estoque/saidas/:id', element: <SaidaDetalhe /> },
            { path: 'estoque/inventarios', element: <Inventarios /> },
            { path: 'estoque/inventarios/:id', element: <InventarioDetalhe /> },
            { path: 'estoque/importar', element: <Importar /> },
            { path: 'estoque/conferencia', element: <Conferencia /> },
            { path: 'estoque/reposicao', element: <Reposicao /> },
            { path: 'estoque/minimo-maximo', element: <MinimoMaximo /> },
            { path: 'etiquetas', element: <Etiquetas /> },
            { path: 'relatorios', element: <Relatorios /> },
            { path: 'fornecedores', element: <Fornecedores /> },
            { path: 'cadastros/categorias', element: <Categorias /> },
            { path: 'cadastros/aparelhos', element: <Aparelhos /> },
            { path: 'cadastros/marcas', element: <ListaSimples rota="marcas" /> },
            { path: 'cadastros/cores', element: <ListaSimples rota="cores" /> },
            { path: 'cadastros/materiais', element: <ListaSimples rota="materiais" /> },
            { path: 'cadastros/formas-pagamento', element: <FormasPagamento /> },
            { path: '*', element: <Aviso titulo="Página não encontrada" /> },
          ],
        },
      ],
    },
  ]);
}
