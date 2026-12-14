import { expect, type Page, test } from '@playwright/test';
import { entrar, sufixo } from './apoio';

/**
 * Fluxo da Fase 7 pela interface: o cliente comprou duas capinhas pretas e troca uma pela azul.
 * A devolução gera um vale-troca, o caixa abre com o vale lançado e a diferença é paga em Pix.
 * No fim, o estoque das duas cores, o vale (sem saldo) e as duas vendas têm que bater.
 */
const PRODUTO = `Capinha Troca ${sufixo}`;

async function saldoNaConsulta(page: Page, sku: string) {
  await page.goto('/');
  await page.getByLabel('Busca').fill(sku);
  const linha = page.getByRole('row').filter({ hasText: sku });
  await expect(linha).toHaveCount(1);
  return linha.getByRole('cell').last();
}

test('troca: devolução em vale-troca usada no caixa, estoque e vendas conferem', async ({
  page,
}) => {
  await entrar(page);
  const api = page.request;

  // Preparação pela API: uma capinha em duas cores, 5 de cada, e a venda de 2 pretas.
  const categorias = await (await api.get('/api/v1/categorias')).json();
  const cores = await (await api.get('/api/v1/cores')).json();
  const modelos = await (
    await api.get('/api/v1/aparelhos/modelos', { params: { busca: 'iPhone 13' } })
  ).json();
  const iphone13 = modelos.itens.find((m: { nome: string }) => m.nome === 'iPhone 13').id;
  const variacao = (cor: string) => ({
    corId: cores.find((c: { nome: string }) => c.nome === cor).id,
    compatibilidades: [{ modeloAparelhoId: iphone13 }],
  });
  const produto = await api.post('/api/v1/produtos', {
    data: {
      nome: PRODUTO,
      categoriaId: categorias.find((c: { nome: string }) => c.nome === 'Capinhas').id,
      precoVenda: 4990,
      variacoes: [variacao('Preto'), variacao('Azul')],
    },
  });
  expect(produto.status()).toBe(201);
  const variacoes = (await produto.json()).variacoes as {
    id: string;
    sku: string;
    cor: { nome: string };
  }[];
  const preta = variacoes.find((x) => x.cor.nome === 'Preto');
  const azul = variacoes.find((x) => x.cor.nome === 'Azul');
  const entrada = await api.post('/api/v1/entradas', {
    data: {
      itens: [preta, azul].map((v) => ({ variacaoId: v!.id, quantidade: 5, custoUnitario: 1500 })),
    },
  });
  expect(entrada.status()).toBe(201);
  const formas = await (await api.get('/api/v1/formas-pagamento')).json();
  const venda = await api.post('/api/v1/vendas', {
    data: {
      chaveIdempotencia: crypto.randomUUID(),
      itens: [{ variacaoId: preta!.id, quantidade: 2, precoUnitario: 4990 }],
      pagamentos: [
        {
          formaPagamentoId: formas.find((f: { tipo: string }) => f.tipo === 'PIX').id,
          valor: 9980,
        },
      ],
    },
  });
  expect(venda.status()).toBe(201);
  const vendaOriginal = await venda.json();

  // 1. Devolução de uma preta, que volta ao estoque, em vale-troca.
  await page.goto(`/vendas/${vendaOriginal.id}`);
  await page.getByRole('link', { name: 'Devolver ou trocar' }).click();
  await expect(page.getByRole('heading', { name: 'Devolver ou trocar' })).toBeVisible();
  await page.getByRole('textbox', { name: `Devolver ${preta!.sku}` }).fill('1');
  await expect(page.getByText('A devolver R$ 49,90')).toBeVisible();
  await page.getByRole('combobox', { name: 'Motivo' }).fill('Cor errada');
  await page.getByRole('button', { name: 'Registrar devolução' }).click();
  const titulo = page.getByRole('heading', { name: /^Devolução \d+ registrada$/ });
  await expect(titulo).toBeVisible();
  const numeroVale = (await titulo.textContent())!.match(/\d+/)![0];
  await expect(page.getByTestId('valor-vale')).toHaveText('R$ 49,90');

  // 2. Troca: o caixa abre com o vale; duas azuis, o vale paga 49,90 e o resto vai no Pix.
  await page.getByRole('button', { name: 'Trocar agora' }).click();
  await expect(page.getByText(`Vale-troca nº ${numeroVale}`)).toBeVisible();
  await expect(page.getByText('Fica R$ 49,90 no vale')).toBeVisible();
  const campo = page.getByRole('textbox', { name: 'Adicionar item' });
  for (let i = 0; i < 2; i++) {
    await campo.fill(azul!.sku);
    await campo.press('Enter');
    await expect(campo).toHaveValue('');
  }
  await expect(page.getByTestId('total-venda')).toHaveText('R$ 99,80');
  await expect(page.getByText('Fica R$ 49,90 no vale')).toHaveCount(0);
  await expect(page.getByTestId('falta-pagar')).toHaveText('R$ 49,90');
  await page.getByRole('button', { name: 'Pix', exact: true }).click();
  await page.getByRole('button', { name: 'Finalizar venda' }).click();
  const concluida = page.getByRole('dialog', { name: /^Venda \d+ finalizada$/ });
  await expect(concluida).toBeVisible();
  await concluida.getByRole('link', { name: 'Ver venda' }).click();
  await expect(page.getByText('Pix + Vale-troca')).toBeVisible();

  // 3. O vale ficou sem saldo e aponta para a venda da troca.
  await page.getByRole('link', { name: `Vale-troca nº ${numeroVale}` }).click();
  await expect(page.getByRole('heading', { name: `Devolução ${numeroVale}` })).toBeVisible();
  await expect(page.getByTestId('saldo-vale')).toHaveText('R$ 0,00');
  await expect(page.getByRole('link', { name: /^Venda \d+$/ })).toHaveCount(2);

  // 4. A venda original mostra o que voltou e não pode mais ser cancelada.
  await page.goto(`/vendas/${vendaOriginal.id}`);
  await expect(page.getByRole('cell', { name: '1 (R$ 49,90)' })).toBeVisible();
  await expect(page.getByRole('link', { name: `Devolução ${numeroVale}` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancelar venda' })).toHaveCount(0);

  // 5. Estoque: preta 5 − 2 + 1 = 4; azul 5 − 2 = 3.
  await expect(await saldoNaConsulta(page, preta!.sku)).toHaveText('4');
  await expect(await saldoNaConsulta(page, azul!.sku)).toHaveText('3');

  // 6. A lista de devoluções acha o vale pelo número.
  await page.getByRole('link', { name: 'Trocas e devoluções' }).click();
  await page.getByLabel('Nº (ou do vale)').fill(numeroVale);
  await expect(page.getByRole('row').filter({ hasText: 'R$ 49,90' })).toHaveCount(1);
});
