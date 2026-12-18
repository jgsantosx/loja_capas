import { expect, test } from '@playwright/test';
import { entrar, sufixo } from './apoio';

/**
 * Perfil vendedor nas entradas (B002): na lista e no detalhe da entrada não aparece nenhum valor
 * (valor, valor total, custo unitário, total), e o atalho "Imprimir etiquetas" continua levando à
 * lista de impressão. O administrador do E2E prepara tudo pela API, cria o vendedor (sufixo único
 * por execução) e confere que ele mesmo vê os valores — assim a ausência no vendedor não passa por
 * engano. São dois logins: o do administrador e o do vendedor.
 */
const PRODUTO = `Capinha Vendedor ${sufixo}`;
const NOTA = `NF${sufixo}`.slice(0, 20);
const VENDEDOR = {
  nome: `Vendedor ${sufixo}`,
  email: `vendedor.${sufixo.toLowerCase()}@e2e.local`,
  senha: `senha-${sufixo.toLowerCase()}`,
};

test('vendedor: entradas sem valores e etiquetas a partir da entrada', async ({
  page,
  browser,
  baseURL,
}) => {
  await entrar(page);
  const api = page.request;

  // Preparação pela API: capinha preta, entrada de 3 unidades a 12,34 e o vendedor da loja ativa.
  const sessao = await (await api.get('/api/v1/auth/sessao')).json();
  const lojaId: string = sessao.lojaAtiva.id;
  const categorias = await (await api.get('/api/v1/categorias')).json();
  const cores = await (await api.get('/api/v1/cores')).json();
  const modelos = await (
    await api.get('/api/v1/aparelhos/modelos', { params: { busca: 'iPhone 13' } })
  ).json();
  const produto = await api.post('/api/v1/produtos', {
    data: {
      nome: PRODUTO,
      categoriaId: categorias.find((c: { nome: string }) => c.nome === 'Capinhas').id,
      precoVenda: 4990,
      variacoes: [
        {
          corId: cores.find((c: { nome: string }) => c.nome === 'Preto').id,
          compatibilidades: [
            {
              modeloAparelhoId: modelos.itens.find((m: { nome: string }) => m.nome === 'iPhone 13')
                .id,
            },
          ],
        },
      ],
    },
  });
  expect(produto.status()).toBe(201);
  const variacao: { id: string; sku: string } = (await produto.json()).variacoes[0];
  const resposta = await api.post('/api/v1/entradas', {
    data: {
      numeroNf: NOTA,
      itens: [{ variacaoId: variacao.id, quantidade: 3, custoUnitario: 1234 }],
    },
  });
  expect(resposta.status()).toBe(201);
  const entrada: { id: string; numero: number } = await resposta.json();
  const usuario = await api.post('/api/v1/usuarios', {
    data: { ...VENDEDOR, papel: 'VENDEDOR', lojaIds: [lojaId] },
  });
  expect(usuario.status()).toBe(201);

  // 1. O administrador vê os valores da entrada.
  await page.goto(`/estoque/entradas/${entrada.id}`);
  await expect(page.getByRole('heading', { name: `Entrada ${entrada.numero}` })).toBeVisible();
  await expect(page.getByText('Valor total', { exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Custo unitário' })).toBeVisible();
  await expect(page.getByRole('cell', { name: /12,34/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: /37,02/ })).toBeVisible();

  // 2. O vendedor, noutro navegador, consulta a mesma entrada sem nenhum valor.
  const contexto = await browser.newContext({ baseURL, locale: 'pt-BR' });
  try {
    const vendedor = await contexto.newPage();
    await entrar(vendedor, VENDEDOR);

    await vendedor.goto('/estoque/entradas');
    await expect(vendedor.getByRole('heading', { name: 'Entradas' })).toBeVisible();
    const linha = vendedor.getByRole('row').filter({ hasText: NOTA });
    await expect(linha).toHaveCount(1);
    await expect(linha).toContainText('1 · 3 un.');
    await expect(vendedor.getByRole('columnheader', { name: 'Nota fiscal' })).toBeVisible();
    await expect(vendedor.getByRole('columnheader', { name: 'Valor' })).toHaveCount(0);
    await expect(linha).not.toContainText('R$');
    await expect(vendedor.getByText('Nova entrada')).toHaveCount(0);

    await linha.click();
    await expect(
      vendedor.getByRole('heading', { name: `Entrada ${entrada.numero}` }),
    ).toBeVisible();
    await expect(vendedor.getByRole('columnheader', { name: 'Quantidade' })).toBeVisible();
    await expect(vendedor.getByText(variacao.sku, { exact: true })).toBeVisible();
    for (const rotulo of ['Valor total', 'Custo unitário', 'Total']) {
      await expect(vendedor.getByText(rotulo, { exact: true })).toHaveCount(0);
    }
    await expect(vendedor.getByText(/R\$|12,34|37,02/)).toHaveCount(0);
    await expect(vendedor.getByRole('button', { name: 'Cancelar entrada' })).toHaveCount(0);

    // 3. O atalho continua: leva à lista de impressão com as quantidades da entrada.
    await vendedor.getByRole('button', { name: 'Imprimir etiquetas' }).click();
    await expect(vendedor.getByRole('heading', { name: 'Etiquetas' })).toBeVisible();
    await expect(
      vendedor.getByRole('textbox', { name: `Etiquetas de ${variacao.sku}` }),
    ).toHaveValue('3');
  } finally {
    await contexto.close();
  }
});
