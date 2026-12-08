import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { criarBanco } from './banco.js';
import { sincronizarCatalogoAparelhos } from './catalogo.js';

/** Pasta das migrações SQL (apps/api/drizzle), válida tanto em src/ quanto em dist/. */
export const PASTA_MIGRACOES = fileURLToPath(new URL('../../drizzle', import.meta.url));

export async function migrar(url: string): Promise<void> {
  const banco = criarBanco(url, 1);
  try {
    await migrate(banco, { migrationsFolder: PASTA_MIGRACOES });
    // Dados mantidos pelo sistema (catálogo padrão de aparelhos) acompanham cada versão.
    await banco.transaction((tx) => sincronizarCatalogoAparelhos(tx));
  } finally {
    await banco.$client.end();
  }
}

// Execução direta: `pnpm db:migrate`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL não definida.');
    process.exit(1);
  }
  await migrar(url);
  console.log('Migrações aplicadas.');
}
