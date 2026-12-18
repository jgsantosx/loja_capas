import { defineConfig } from '@playwright/test';

// O teste de ponta a ponta usa o ambiente de desenvolvimento já rodando (pnpm db:up,
// pnpm db:migrate, pnpm db:seed e pnpm dev). Credenciais: E2E_EMAIL/E2E_SENHA ou as do seed.
// No CI, o job `e2e` de .github/workflows/ci.yml sobe banco, API e interface com dados fictícios.
try {
  process.loadEnvFile('../../.env');
} catch {
  // sem .env: usa só as variáveis do ambiente
}

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  // No CI: test.only esquecido falha a execução, e o relatório HTML vira artefato quando falha.
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: process.env.E2E_URL ?? 'http://localhost:5173',
    // Usa o Google Chrome instalado na máquina (não precisa baixar navegador).
    channel: process.env.E2E_CANAL ?? 'chrome',
    locale: 'pt-BR',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
