import { expect, type Page, test } from '@playwright/test';
import { credenciaisAdmin, entrar, sufixo } from './apoio';

/**
 * Fluxo da Fase 4 pela interface: venda com leitor de código, desconto, dois pagamentos com
 * troco, cancelamento; vendedor com desconto acima do limite liberado pelo gerente no caixa.
 */
const PRODUTO = `Capinha Venda ${sufixo}`;

async function lerCodigo(page: Page, codigo: string) {
  const campo = page.getByRole('textbox', { name: 'Adicionar item' });
  await campo.fill(codigo);
  await campo.press('Enter');
  await expect(campo).toHaveValue('');
}

async function saldoNaConsulta(page: Page, sku: string) {
  await page.goto('/');
  await page.getByLabel('Busca').fill(sku);
  const linha = page.getByRole('row').filter({ hasText: sku });
  await expect(linha).toHaveCount(1);
  return linha.getByRole('cell').last();
}

/** Lança um pagamento: digita o valor e toca na forma. */
async function pagar(page: Page, valor: string, forma: string) {
  await page.getByRole('textbox', { name: 'Valor do pagamento' }).fill(valor);
  await page.getByRole('button', { name: forma, exact: true }).click();
}

test('caixa: venda, troco, cancelamento e desconto liberado pelo gerente', async ({
  page,
  browser,
}) => {
  await entrar(page);
  const api = page.request;

  // Preparação pela API: produto com 5 unidades (custo 15,00) e um vendedor.
  const sessao = await (await api.get('/api/v1/auth/sessao')).json();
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
  const variacao = (await produto.json()).variacoes[0];
  const sku: string = variacao.sku;
  expect(
    (
      await api.post('/api/v1/entradas', {
        data: { itens: [{ variacaoId: variacao.id, quantidade: 5, custoUnitario: 1500 }] },
      })
    ).status(),
  ).toBe(201);
  const vendedor = {
    email: `vendedor.${sufixo.toLowerCase()}@teste.local`,
    senha: 'senha-do-vendedor',
  };
  expect(
    (
      await api.post('/api/v1/usuarios', {
        data: {
          nome: `Vendedor ${sufixo}`,
          email: vendedor.email,
          senha: vendedor.senha,
          papel: 'VENDEDOR',
          lojaIds: [sessao.lojaAtiva.id],
        },
      })
    ).status(),
  ).toBe(201);

  // 1. Venda: duas leituras do código, 10% de desconto, Pix + dinheiro com troco.
  await page.goto('/vendas/nova');
  await lerCodigo(page, sku);
  await lerCodigo(page, sku);
  await expect(page.getByRole('textbox', { name: `Quantidade de ${sku}` })).toHaveValue('2');
  await page.getByRole('textbox', { name: 'Desconto na venda' }).fill('10%');
  await expect(page.getByTestId('total-venda')).toHaveText('R$ 89,82');
  await pagar(page, '50,00', 'Pix');
  await expect(page.getByTestId('falta-pagar')).toHaveText('R$ 39,82');
  await pagar(page, '50,00', 'Dinheiro');
  await expect(page.getByTestId('troco')).toHaveText('R$ 10,18');
  await page.getByRole('button', { name: 'Finalizar venda' }).click();
  const concluida = page.getByRole('dialog', { name: /^Venda \d+ finalizada$/ });
  await expect(concluida).toBeVisible();
  await expect(concluida.getByText('R$ 10,18')).toBeVisible();
  await concluida.getByRole('link', { name: 'Ver venda' }).click();
  await expect(page.getByRole('heading', { name: /^Venda \d+$/ })).toBeVisible();
  await expect(page.getByText('Dinheiro + Pix')).toBeVisible();
  await expect(page.getByText('recebido R$ 50,00, troco R$ 10,18')).toBeVisible();
  // Lucro bruto: 89,82 − 2 × 15,00.
  await expect(page.getByText('R$ 59,82 (66,6%)')).toBeVisible();
  const detalhe = page.url();
  await expect(await saldoNaConsulta(page, sku)).toHaveText('3');

  // 2. Cancelamento: os itens voltam ao estoque.
  await page.goto(detalhe);
  await page.getByRole('button', { name: 'Cancelar venda' }).click();
  const modal = page.getByRole('dialog', { name: /Cancelar a venda/ });
  await modal.getByLabel('Motivo').fill('Cliente desistiu');
  await modal.getByLabel('Entendo que o cancelamento não pode ser desfeito').check();
  await modal.getByRole('button', { name: 'Cancelar venda' }).click();
  await expect(page.getByText('Venda cancelada', { exact: true })).toBeVisible();
  await expect(page.getByText(/: Cliente desistiu$/)).toBeVisible();
  await expect(await saldoNaConsulta(page, sku)).toHaveText('5');

  // 3. Vendedor com 20% de desconto (limite 10%): o gerente libera no caixa dele.
  const contexto = await browser.newContext();
  const caixa = await contexto.newPage();
  await entrar(caixa, vendedor);
  await caixa.goto('/vendas/nova');
  await lerCodigo(caixa, sku);
  await caixa.getByRole('textbox', { name: 'Desconto na venda' }).fill('20%');
  await expect(caixa.getByText(/passa do seu limite de 10%/)).toBeVisible();
  await expect(caixa.getByTestId('total-venda')).toHaveText('R$ 39,92');
  await pagar(caixa, '', 'Pix');
  await caixa.getByRole('button', { name: 'Finalizar venda' }).click();
  const autorizacao = caixa.getByRole('dialog', { name: 'Autorização do gerente' });
  await expect(autorizacao.getByText(/O desconto de 20% passa do seu limite/)).toBeVisible();
  const admin = credenciaisAdmin();
  await autorizacao.getByLabel('E-mail do gerente').fill(admin.email);
  await autorizacao.getByLabel('Senha do gerente').fill('senha-errada');
  await autorizacao.getByRole('button', { name: 'Autorizar' }).click();
  await expect(autorizacao.getByText('E-mail ou senha incorretos.')).toBeVisible();
  await autorizacao.getByLabel('Senha do gerente').fill(admin.senha);
  await autorizacao.getByRole('button', { name: 'Autorizar' }).click();
  await expect(caixa.getByRole('dialog', { name: /^Venda \d+ finalizada$/ })).toBeVisible();
  await caixa.getByRole('link', { name: 'Ver venda' }).click();
  await expect(caixa.getByText(`Desconto liberado por ${sessao.usuario.nome}.`)).toBeVisible();
  // O vendedor não vê custo nem lucro.
  await expect(caixa.getByText('Lucro bruto')).toHaveCount(0);
  await contexto.close();

  // 4. Histórico do dia: a venda cancelada não entra no total.
  await page.goto('/vendas');
  await expect(page.getByText('Vendas finalizadas')).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'cancelada' }).first()).toBeVisible();
  await expect(await saldoNaConsulta(page, sku)).toHaveText('4');
});
