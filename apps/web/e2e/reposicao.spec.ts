import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { entrar, sufixo } from './apoio';

/**
 * Fluxo da Fase 5 pela interface: mínimo e máximo definidos na tela de edição em massa, a venda
 * leva o item a estoque baixo, o painel de reposição mostra o alerta e a sugestão, e a lista de
 * compra do fornecedor sai copiada e em planilha. A entrada da mercadoria tira o alerta.
 */
const PRODUTO = `Capinha Repor ${sufixo}`;
const FORNECEDOR = `Atacado Repor ${sufixo}`;

test('reposição: mínimo e máximo, alerta depois da venda e lista de compra', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await entrar(page);
  const api = page.request;

  // Preparação pela API: fornecedor, produto (principal: o fornecedor) e 5 unidades.
  const categorias = await (await api.get('/api/v1/categorias')).json();
  const cores = await (await api.get('/api/v1/cores')).json();
  const modelos = await (
    await api.get('/api/v1/aparelhos/modelos', { params: { busca: 'iPhone 13' } })
  ).json();
  const fornecedor = await api.post('/api/v1/fornecedores', {
    data: { razaoSocial: FORNECEDOR, whatsapp: '11999990000' },
  });
  expect(fornecedor.status()).toBe(201);
  const produto = await api.post('/api/v1/produtos', {
    data: {
      nome: PRODUTO,
      categoriaId: categorias.find((c: { nome: string }) => c.nome === 'Capinhas').id,
      precoVenda: 4990,
      fornecedores: [{ fornecedorId: (await fornecedor.json()).id, codigoFornecedor: 'AR-15' }],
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
  const variacao = (await produto.json()).variacoes[0];
  const sku: string = variacao.sku;
  const entrada = (quantidade: number) =>
    api.post('/api/v1/entradas', {
      data: { itens: [{ variacaoId: variacao.id, quantidade, custoUnitario: 1500 }] },
    });
  expect((await entrada(5)).status()).toBe(201);

  // Mínimo 4 e máximo 10 pela tela de edição em massa.
  await page.getByRole('link', { name: 'Mínimo e máximo' }).click();
  await expect(page.getByRole('heading', { name: 'Mínimo e máximo' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Buscar' }).fill(sku);
  await expect(page.getByRole('row').filter({ hasText: sku })).toHaveCount(1);
  await page.getByRole('checkbox', { name: `Marcar ${sku}` }).check();
  await page.getByRole('textbox', { name: 'Mínimo', exact: true }).fill('4');
  await page.getByRole('textbox', { name: 'Máximo', exact: true }).fill('3');
  await page.getByRole('button', { name: 'Preencher' }).click();
  // Máximo menor que o mínimo: não deixa salvar.
  await expect(page.getByText('Máximo menor que o mínimo')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Salvar alterações' })).toBeDisabled();
  await page.getByRole('textbox', { name: `Máximo de ${sku}` }).fill('10');
  await expect(page.getByText('1 item alterado')).toBeVisible();
  await page.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(page.getByText('1 item atualizado.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: `Mínimo de ${sku}` })).toHaveValue('4');

  // Saldo 5 > mínimo 4: ainda não é alerta.
  await page.getByRole('link', { name: 'Reposição' }).click();
  await expect(page.getByRole('heading', { name: 'Reposição' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Buscar' }).fill(sku);
  await expect(page.getByText('Nenhum item em falta com estes filtros.')).toBeVisible();

  // Venda de 2: saldo 3, abaixo do mínimo.
  const formas = await (await api.get('/api/v1/formas-pagamento')).json();
  const venda = await api.post('/api/v1/vendas', {
    data: {
      chaveIdempotencia: crypto.randomUUID(),
      itens: [{ variacaoId: variacao.id, quantidade: 2, precoUnitario: 4990 }],
      pagamentos: [
        {
          formaPagamentoId: formas.find((f: { tipo: string }) => f.tipo === 'PIX').id,
          valor: 9980,
        },
      ],
    },
  });
  expect(venda.status()).toBe(201);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Reposição' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Buscar' }).fill(sku);
  const linha = page.getByRole('row').filter({ hasText: sku });
  await expect(linha).toHaveCount(1);
  await expect(linha.getByRole('cell').nth(1)).toHaveText('3');
  await expect(linha.getByRole('cell').nth(2)).toHaveText('4 / 10');
  await expect(linha.getByRole('cell').nth(5)).toContainText('7');
  await expect(linha.getByRole('cell').nth(5)).toContainText('até o máximo');
  await expect(linha.getByRole('cell').nth(6)).toContainText(FORNECEDOR);
  await expect(linha.getByRole('cell').nth(6)).toContainText('cód. AR-15');
  // O menu mostra quantos itens estão em falta.
  await expect(page.getByRole('link', { name: /Reposição/ }).getByLabel(/em falta/)).toBeVisible();

  // Na Consulta, o saldo aparece como baixo.
  await page.getByRole('link', { name: 'Consulta' }).click();
  await expect(page.getByRole('heading', { name: 'Consulta' })).toBeVisible();
  await page.getByLabel('Busca').fill(sku);
  await expect(page.getByRole('row').filter({ hasText: sku }).getByText('3 · baixo')).toBeVisible();

  // Lista de compra do fornecedor: ajusta a quantidade, copia e baixa a planilha.
  await page.getByRole('link', { name: 'Reposição' }).click();
  await expect(page.getByRole('heading', { name: 'Reposição' })).toBeVisible();
  await page.getByText('Lista de compra', { exact: true }).click();
  await page.getByRole('button', { name: new RegExp(FORNECEDOR) }).click();
  await expect(page.getByRole('heading', { name: `Pedido para ${FORNECEDOR}` })).toBeVisible();
  await expect(page.getByText('WhatsApp 11999990000')).toBeVisible();
  const comprar = page.getByRole('textbox', { name: `Comprar ${sku}` });
  await expect(comprar).toHaveValue('7');
  await comprar.fill('8');
  await expect(page.getByTestId('unidades-pedido')).toHaveText('8 unidades');

  await page.getByRole('button', { name: 'Copiar pedido' }).click();
  await expect(page.getByText('Pedido copiado.', { exact: false })).toBeVisible();
  const copiado = await page.evaluate(() => navigator.clipboard.readText());
  expect(copiado).toContain(`Pedido — ${FORNECEDOR}`);
  expect(copiado).toContain(`8 × ${PRODUTO}`);
  expect(copiado).toContain(`(cód. AR-15; SKU ${sku})`);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar planilha' }).click(),
  ]);
  const planilha = await readFile((await download.path())!, 'utf8');
  expect(planilha).toContain('Quantidade;Código do fornecedor;SKU;Item;Saldo na loja');
  expect(planilha).toContain(`8;AR-15;${sku};${PRODUTO}`);

  // A mercadoria chegou: o alerta some.
  expect((await entrada(8)).status()).toBe(201);
  await page.getByText('Itens em falta', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Buscar' }).fill(sku);
  await expect(page.getByText('Nenhum item em falta com estes filtros.')).toBeVisible();
});
