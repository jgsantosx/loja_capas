import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { entrar, escolher, sufixo } from './apoio';

/**
 * Fluxo da Fase 6 pela interface. O teste cria uma marca de acessório só sua e filtra por ela,
 * para que os números não dependam do que já existe no banco de desenvolvimento: entrada de
 * 10 unidades a R$ 15,00, venda de 3 a R$ 49,90 e uma avaria. Cada aba tem que mostrar
 * exatamente esse histórico.
 */
const MARCA = `Marca Rel ${sufixo}`;
const PRODUTO = `Capinha Rel ${sufixo}`;

test('relatórios: resumo, vendas, produtos, estoque parado e movimento batem com o histórico', async ({
  page,
}) => {
  await entrar(page);
  const api = page.request;

  // Preparação pela API.
  const marca = await api.post('/api/v1/marcas', { data: { nome: MARCA } });
  expect(marca.status()).toBe(201);
  const categorias = await (await api.get('/api/v1/categorias')).json();
  const cores = await (await api.get('/api/v1/cores')).json();
  const modelos = await (
    await api.get('/api/v1/aparelhos/modelos', { params: { busca: 'iPhone 13' } })
  ).json();
  const produto = await api.post('/api/v1/produtos', {
    data: {
      nome: PRODUTO,
      categoriaId: categorias.find((c: { nome: string }) => c.nome === 'Capinhas').id,
      marcaId: (await marca.json()).id,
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
  const variacao = (await produto.json()).variacoes[0];
  const sku: string = variacao.sku;
  const entrada = await api.post('/api/v1/entradas', {
    data: { itens: [{ variacaoId: variacao.id, quantidade: 10, custoUnitario: 1500 }] },
  });
  expect(entrada.status()).toBe(201);
  const formas = await (await api.get('/api/v1/formas-pagamento')).json();
  const venda = await api.post('/api/v1/vendas', {
    data: {
      chaveIdempotencia: crypto.randomUUID(),
      itens: [{ variacaoId: variacao.id, quantidade: 3, precoUnitario: 4990 }],
      pagamentos: [
        {
          formaPagamentoId: formas.find((f: { tipo: string }) => f.tipo === 'PIX').id,
          valor: 14970,
        },
      ],
    },
  });
  expect(venda.status()).toBe(201);
  const saida = await api.post('/api/v1/saidas', {
    data: { motivo: 'AVARIA', itens: [{ variacaoId: variacao.id, quantidade: 1 }] },
  });
  expect(saida.status()).toBe(201);

  // Relatórios, filtrando pela marca do teste (recarrega: a lista de marcas fica em cache).
  await page.reload();
  await page.getByRole('link', { name: 'Relatórios' }).click();
  await expect(page.getByRole('heading', { name: 'Relatórios' })).toBeVisible();
  await escolher(page, 'Marca do acessório', MARCA);

  // Resumo: 3 × 49,90 = 149,70; custo 3 × 15,00 = 45,00; lucro 104,70 (69,9%).
  const resumo = page.getByRole('tabpanel', { name: 'Resumo' });
  await expect(resumo.getByLabel('Faturamento')).toContainText('R$ 149,70');
  await expect(resumo.getByLabel('Lucro bruto')).toContainText('R$ 104,70');
  await expect(resumo.getByLabel('Lucro bruto')).toContainText('Margem 69,9%');
  await expect(resumo.getByLabel('Vendas', { exact: true })).toContainText('1');
  await expect(resumo.getByLabel('Unidades vendidas')).toContainText('3');
  await expect(resumo.getByLabel('Total de perdas')).toContainText('R$ 15,00');
  await expect(resumo.getByLabel('Avaria / defeito')).toContainText('1 unidade');
  await expect(resumo.getByLabel('Unidades em estoque')).toContainText('6');
  await expect(resumo.getByLabel('Valor pelo custo')).toContainText('R$ 90,00');

  // O filtro fica na URL: recarregar mantém os mesmos números.
  await page.reload();
  await expect(resumo.getByLabel('Faturamento')).toContainText('R$ 149,70');

  // Vendas por dia e por categoria, e a planilha.
  await page.getByRole('tab', { name: 'Vendas' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Capinhas' })).toContainText('R$ 149,70');
  const total = page.getByRole('row').filter({ hasText: 'Total' });
  await expect(total).toContainText('R$ 149,70');
  await expect(total).toContainText('R$ 104,70');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar planilha' }).click(),
  ]);
  const planilha = await readFile((await download.path())!, 'utf8');
  expect(planilha).toContain(
    'Período;Vendas;Unidades;Valor bruto;Descontos;Devoluções;Faturamento;Custo;Lucro bruto',
  );
  expect(planilha).toContain('Total;1;3;149,70;0,00;0,00;149,70;45,00;104,70');

  // Produtos: mais vendidos e mais perdas.
  await page.getByRole('tab', { name: 'Produtos' }).click();
  const linha = page.getByRole('row').filter({ hasText: sku });
  await expect(linha).toHaveCount(1);
  await expect(linha.getByRole('cell').nth(2)).toHaveText('3');
  await expect(linha.getByRole('cell').nth(3)).toHaveText('R$ 149,70');
  await escolher(page, 'Ordenar por', 'Mais perdas');
  await expect(linha.getByRole('cell').nth(7)).toHaveText('1');

  // Estoque parado: o item acabou de chegar, ainda não está parado.
  await page.getByRole('tab', { name: 'Estoque parado' }).click();
  await expect(page.getByText('Nenhum item parado com estes filtros.')).toBeVisible();
  await expect(page.getByLabel('SKUs parados')).toContainText('0');

  // Entradas e saídas: 0 + 10 − 3 − 1 = 6.
  await page.getByRole('tab', { name: 'Entradas e saídas' }).click();
  const movimento = page.getByRole('table').first();
  await expect(movimento.getByRole('row').filter({ hasText: 'Saldo no início' })).toContainText(
    '0',
  );
  await expect(movimento.getByRole('row').filter({ hasText: 'Entradas' })).toContainText('+10');
  await expect(movimento.getByRole('row').filter({ hasText: /^Vendas/ })).toContainText('−3');
  await expect(movimento.getByRole('row').filter({ hasText: 'avaria' })).toContainText('−1');
  await expect(movimento.getByRole('row').filter({ hasText: 'Saldo no fim' })).toContainText('6');
  await expect(page.getByRole('row').filter({ hasText: 'Sem fornecedor' })).toContainText(
    'R$ 150,00',
  );
});
