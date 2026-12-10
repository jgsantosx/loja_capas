import { expect, type Page, test } from '@playwright/test';

/**
 * Fluxo da Fase 2 pela interface: cadastra produtos com a grade (aparelho × cor) e confere os
 * exemplos de consulta da especificação. Os nomes levam um sufixo único, então o teste pode
 * rodar várias vezes no mesmo banco.
 */
const sufixo = Date.now().toString(36).toUpperCase();
const CAPINHA = `Capinha Teste ${sufixo}`;
const PELICULA = `Pelicula Teste ${sufixo}`;

async function entrar(page: Page) {
  const email = process.env.E2E_EMAIL ?? process.env.SEED_ADMIN_EMAIL;
  const senha = process.env.E2E_SENHA ?? process.env.SEED_ADMIN_SENHA;
  if (!email || !senha) throw new Error('Defina E2E_EMAIL e E2E_SENHA (ou SEED_ADMIN_* no .env).');
  await page.goto('/');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Consulta' })).toBeVisible();
}

async function escolher(page: Page, rotulo: string, opcao: string) {
  await page.getByRole('combobox', { name: rotulo, exact: true }).click();
  await page.getByRole('option', { name: opcao, exact: true }).click();
}

async function escolherModelos(page: Page, buscas: [string, string][]) {
  const campo = page.getByRole('combobox', { name: 'Modelos de aparelho' });
  for (const [busca, opcao] of buscas) {
    await campo.fill(busca);
    await page.getByRole('option', { name: opcao, exact: true }).click();
  }
  await campo.press('Escape');
}

async function escolherVarios(page: Page, rotulo: string, opcoes: string[]) {
  const campo = page.getByRole('combobox', { name: rotulo, exact: true });
  await campo.click();
  for (const o of opcoes) await page.getByRole('option', { name: o, exact: true }).click();
  await campo.press('Escape');
}

async function cadastrar(
  page: Page,
  dados: {
    nome: string;
    categoria: string;
    preco: string;
    modelos: [string, string][];
    cores?: string[];
  },
) {
  await page.goto('/produtos/novo');
  await page.getByLabel('Nome').fill(dados.nome);
  await page.getByLabel('Preço de venda').fill(dados.preco);
  await escolher(page, 'Categoria', dados.categoria);
  await escolherModelos(page, dados.modelos);
  if (dados.cores) await escolherVarios(page, 'Cores', dados.cores);
  await page.getByRole('button', { name: 'Adicionar à grade' }).click();
  await page.getByRole('button', { name: 'Salvar produto' }).click();
  await expect(page.getByRole('heading', { name: dados.nome })).toBeVisible();
}

test('cadastra produtos pela grade e encontra nas consultas da especificação', async ({ page }) => {
  await entrar(page);

  await cadastrar(page, {
    nome: CAPINHA,
    categoria: 'Capinhas',
    preco: '49,90',
    modelos: [
      ['iphone 13', 'Apple iPhone 13'],
      ['iphone 14', 'Apple iPhone 14'],
    ],
    cores: ['Preto', 'Azul'],
  });
  // 2 modelos × 2 cores = 4 SKUs, com o preço padrão do produto.
  await expect(page.getByRole('heading', { name: 'Variações (4)' })).toBeVisible();
  const variacoes = page.getByRole('row').filter({ hasText: 'iPhone 13' });
  await expect(variacoes).toHaveCount(2);
  await expect(variacoes.first()).toContainText('R$ 49,90');

  // Preço próprio em uma variação.
  await page
    .getByRole('row')
    .filter({ hasText: 'iPhone 13' })
    .filter({ hasText: 'Azul' })
    .getByRole('button', { name: 'Editar' })
    .click();
  await page.getByLabel('Preço próprio').fill('59,90');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(
    page.getByRole('row').filter({ hasText: 'iPhone 13' }).filter({ hasText: 'Azul' }),
  ).toContainText('R$ 59,90');

  await cadastrar(page, {
    nome: PELICULA,
    categoria: 'Películas',
    preco: '25',
    modelos: [
      ['galaxy a15', 'Samsung Galaxy A15'],
      ['s24 ultra', 'Samsung Galaxy S24 Ultra'],
      ['iphone 13', 'Apple iPhone 13'],
    ],
  });
  await expect(page.getByRole('heading', { name: 'Variações (3)' })).toBeVisible();

  // "Todas as capinhas disponíveis para iPhone 13 (cores, quantidades, preços)".
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Busca' }).fill(`capinha iphone 13 ${sufixo}`);
  const linhas = page.getByRole('row').filter({ hasText: CAPINHA });
  await expect(linhas).toHaveCount(2);
  await expect(linhas.filter({ hasText: 'Preto' })).toContainText('R$ 49,90');
  await expect(linhas.filter({ hasText: 'Azul' })).toContainText('R$ 59,90');
  await expect(page.getByRole('row').filter({ hasText: 'iPhone 14' })).toHaveCount(0);

  // "Todas as películas disponíveis para aparelhos Samsung".
  await page.goto('/');
  await escolher(page, 'Categoria', 'Películas');
  await escolher(page, 'Marca do aparelho', 'Samsung');
  await page.getByRole('textbox', { name: 'Busca' }).fill(sufixo);
  const peliculas = page.getByRole('row').filter({ hasText: PELICULA });
  await expect(peliculas).toHaveCount(2);
  await expect(peliculas.filter({ hasText: 'Galaxy A15' })).toHaveCount(1);
  await expect(peliculas.filter({ hasText: 'Galaxy S24 Ultra' })).toHaveCount(1);
  await expect(peliculas.filter({ hasText: 'iPhone' })).toHaveCount(0);
});
