import { fileURLToPath } from 'node:url';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // O NestJS depende dos metadados de decorators; o SWC os gera (o transformador padrão do Vite não).
  plugins: [swc.vite()],
  resolve: {
    alias: {
      // Testes usam o código-fonte do pacote compartilhado, sem precisar compilá-lo antes.
      '@loja/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 180_000,
  },
});
