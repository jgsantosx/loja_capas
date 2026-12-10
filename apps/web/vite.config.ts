import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const shared = fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url));

export default defineConfig({
  plugins: [react()],
  // O pacote compartilhado é usado direto do código-fonte (sem precisar compilar antes).
  resolve: { alias: { '@loja/shared': shared } },
  server: {
    port: 5173,
    // Em desenvolvimento a API roda em outra porta; o proxy mantém tudo na mesma origem
    // (o cookie de sessão funciona sem CORS).
    proxy: { '/api': `http://localhost:${process.env.PORTA ?? 3000}` },
  },
  // Sistema interno: um pacote único (~280 kB comprimido) que fica em cache no navegador.
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 1200 },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/teste-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
});
