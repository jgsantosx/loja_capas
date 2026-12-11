import { expect, type Page } from '@playwright/test';

/**
 * Sufixo único por execução: o teste pode rodar várias vezes no mesmo banco. Só letras (o
 * horário em base 26, com os algarismos trocados por Q–Z): com números, um sufixo como
 * "MXJ913OB" faria a busca "iphone 13" achar também os itens do iPhone 14 pelo SKU.
 */
export const sufixo = Date.now()
  .toString(26)
  .toUpperCase()
  .replace(/[0-9]/g, (d) => 'QRSTUVWXYZ'[Number(d)]!);

/** Administrador usado nos testes (E2E_* ou o do seed). */
export function credenciaisAdmin(): { email: string; senha: string } {
  const email = process.env.E2E_EMAIL ?? process.env.SEED_ADMIN_EMAIL;
  const senha = process.env.E2E_SENHA ?? process.env.SEED_ADMIN_SENHA;
  if (!email || !senha) throw new Error('Defina E2E_EMAIL e E2E_SENHA (ou SEED_ADMIN_* no .env).');
  return { email, senha };
}

export async function entrar(page: Page, { email, senha } = credenciaisAdmin()) {
  await page.goto('/');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Consulta' })).toBeVisible();
}

export async function escolher(page: Page, rotulo: string, opcao: string) {
  await page.getByRole('combobox', { name: rotulo, exact: true }).click();
  await page.getByRole('option', { name: opcao, exact: true }).click();
}
