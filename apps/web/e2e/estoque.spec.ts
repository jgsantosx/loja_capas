import { expect, type Page, test } from '@playwright/test';
import { entrar, escolher, sufixo } from './apoio';

/**
 * Fluxo da Fase 3 pela interface: carga inicial por planilha, entrada com leitor de código,
 * saída com saldo negativo autorizado, inventário, extrato do item e conferência.
 */
const CAPINHA = `Capinha Estoque ${sufixo}`;
const PELICULA = `Pelicula Estoque ${sufixo}`;

async function linhaDaConsulta(page: Page, busca: string, cor: string | null) {
  await page.goto('/');
  await page.getByLabel('Busca').fill(busca);
  const linhas = page.getByRole('row').filter({ hasText: busca });
  const linha = cor ? linhas.filter({ hasText: cor }) : linhas;
  await expect(linha).toHaveCount(1);
  return linha;
}

/** Leitor de código de barras: digita o código e aperta Enter. */
async function lerCodigo(page: Page, codigo: string) {
  const campo = page.getByRole('textbox', { name: /Adicionar item|Contar item/ });
  await campo.fill(codigo);
  await campo.press('Enter');
  await expect(campo).toHaveValue('');
}

test('carga por planilha, entrada, saída, inventário e conferência', async ({ page }) => {
  await entrar(page);

  // 1. Carga inicial: planilha CSV (formato do Excel brasileiro, com ";").
  await page.goto('/estoque/importar');
  const csv = [
    'Produto;Categoria;Aparelhos;Cor;Preço de venda;Custo;Quantidade',
    `${CAPINHA};Capinhas;iPhone 13;Preto;49,90;18,50;5`,
    `${CAPINHA};Capinhas;iPhone 13;Azul;49,90;18,50;2`,
    `${PELICULA};Películas;Galaxy A15;;29,90;6,00;10`,
  ].join('\r\n');
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'carga.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByRole('combobox', { name: 'Produto', exact: true })).toHaveValue(
    'A — Produto',
  );
  await page.getByRole('button', { name: 'Conferir' }).click();
  await expect(page.getByText('Tudo certo')).toBeVisible();
  await page.getByRole('button', { name: 'Importar', exact: true }).click();
  await expect(page.getByText('Importação concluída')).toBeVisible();
  await expect(
    page.getByText('2 produtos e 3 itens cadastrados; 3 saldos atualizados.'),
  ).toBeVisible();

  // 2. A consulta mostra o saldo da loja.
  const preto = await linhaDaConsulta(page, CAPINHA, 'Preto');
  await expect(preto.getByRole('cell').last()).toHaveText('5');
  const skuPreto = (await preto.getByRole('cell').first().innerText()).trim();
  const pelicula = await linhaDaConsulta(page, PELICULA, null);
  await expect(pelicula.getByRole('cell').last()).toHaveText('10');
  const skuPelicula = (await pelicula.getByRole('cell').first().innerText()).trim();

  // 3. Entrada de 3 unidades pelo leitor de código (cada leitura soma 1).
  await page.goto('/estoque/entradas/nova');
  for (let i = 0; i < 3; i++) await lerCodigo(page, skuPreto);
  await expect(page.getByRole('textbox', { name: `Quantidade de ${skuPreto}` })).toHaveValue('3');
  await page.getByRole('textbox', { name: `Custo de ${skuPreto}` }).fill('20,00');
  await page.getByRole('button', { name: 'Confirmar entrada' }).click();
  await expect(page.getByRole('heading', { name: /^Entrada \d+$/ })).toBeVisible();
  await expect(page.getByText('R$ 60,00').first()).toBeVisible();

  // 4. Saída maior que o saldo: o gerente/admin autoriza o negativo.
  await page.goto('/estoque/saidas/nova');
  await escolher(page, 'Motivo', 'Avaria / defeito');
  await lerCodigo(page, skuPelicula);
  await page.getByRole('textbox', { name: `Quantidade de ${skuPelicula}` }).fill('12');
  await expect(page.getByText('fica -2')).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar saída' }).click();
  await expect(page.getByText('Estes itens vão ficar com saldo negativo:')).toBeVisible();
  await page.getByRole('button', { name: 'Autorizar saldo negativo' }).click();
  await expect(page.getByRole('heading', { name: /^Saída \d+$/ })).toBeVisible();
  await expect(page.getByText('Saldo negativo autorizado por')).toBeVisible();

  // 5. Inventário: contou 2 da capinha preta (sistema tem 8).
  await page.goto('/estoque/inventarios');
  await page.getByRole('button', { name: 'Novo inventário' }).click();
  await page.getByLabel('Descrição').fill(`Vitrine ${sufixo}`);
  await page.getByRole('button', { name: 'Abrir e começar a contar' }).click();
  await expect(page.getByRole('heading', { name: /^Inventário \d+$/ })).toBeVisible();
  await lerCodigo(page, skuPreto);
  await lerCodigo(page, skuPreto);
  const contado = page.getByRole('textbox', { name: `Contado de ${skuPreto}` });
  await expect(contado).toHaveValue('2');
  await expect(page.getByRole('row').filter({ hasText: skuPreto })).toContainText('−6');
  await page.getByRole('button', { name: 'Finalizar', exact: true }).click();
  await page.getByRole('button', { name: 'Finalizar e ajustar saldos' }).click();
  await expect(page.getByText('finalizado', { exact: true })).toBeVisible();

  // 6. Extrato do item no cadastro do produto.
  const linha = await linhaDaConsulta(page, CAPINHA, 'Preto');
  await expect(linha.getByRole('cell').last()).toHaveText('2');
  await linha.click();
  await page.getByRole('button', { name: `Estoque de ${skuPreto}` }).click();
  const painel = page.getByRole('dialog');
  await expect(painel.getByText(/^Inventário \d+$/)).toBeVisible();
  await expect(painel.getByText(/^Entrada \d+$/)).toBeVisible();
  await expect(painel.getByText(/^Carga inicial \(planilha\)/)).toBeVisible();
  await page.keyboard.press('Escape');

  // 7. Conferência: saldo = soma do histórico.
  await page.goto('/estoque/conferencia');
  await page.getByRole('button', { name: 'Conferir agora' }).click();
  await expect(page.getByText('Nenhuma divergência')).toBeVisible();
});
