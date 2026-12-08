import { randomUUID } from 'node:crypto';
import pg from 'pg';

export const BANCO_MODELO = 'loja_modelo_testes';

export function trocarBanco(url: string, nome: string): string {
  const u = new URL(url);
  u.pathname = `/${nome}`;
  return u.toString();
}

async function executarComoAdmin(urlAdmin: string, comando: string): Promise<void> {
  const cliente = new pg.Client({ connectionString: urlAdmin });
  await cliente.connect();
  try {
    await cliente.query(comando);
  } finally {
    await cliente.end();
  }
}

/** Cria um banco isolado, já migrado, clonando o banco-modelo. */
export async function criarBancoIsolado(urlAdmin: string): Promise<{ url: string; nome: string }> {
  const nome = `t_${randomUUID().replaceAll('-', '')}`;
  // Clonagens simultâneas do mesmo modelo podem colidir (55006); tenta de novo.
  for (let tentativa = 1; ; tentativa++) {
    try {
      await executarComoAdmin(urlAdmin, `CREATE DATABASE ${nome} TEMPLATE ${BANCO_MODELO}`);
      break;
    } catch (erro) {
      if ((erro as { code?: string }).code !== '55006' || tentativa >= 10) throw erro;
      await new Promise((r) => setTimeout(r, 100 * tentativa));
    }
  }
  return { url: trocarBanco(urlAdmin, nome), nome };
}

export async function removerBanco(urlAdmin: string, nome: string): Promise<void> {
  await executarComoAdmin(urlAdmin, `DROP DATABASE IF EXISTS ${nome} WITH (FORCE)`);
}
