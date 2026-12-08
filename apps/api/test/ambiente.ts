import '@loja/shared';
import type { Papel } from '@loja/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { inject } from 'vitest';
import { carregarEnv } from '../src/config/env.js';
import { criarApp } from '../src/criar-app.js';
import { type Banco, criarBanco } from '../src/db/banco.js';
import { garantirPadroesEmpresa } from '../src/db/dados/padroes-empresa.js';
import { empresas, lojas, usuarios, usuariosLojas } from '../src/db/schema/index.js';
import { gerarHashSenha } from '../src/modulos/auth/senhas.js';
import { criarBancoIsolado, removerBanco } from './banco-teste.js';

export const API = '/api/v1';
export const SENHA_PADRAO = 'senha-de-teste-123';

export type Agente = ReturnType<typeof request.agent>;

export interface Ambiente {
  app: NestExpressApplication;
  banco: Banco;
  /** Cliente HTTP sem sessão. */
  anonimo(): Agente;
  /** Faz login e devolve um cliente HTTP que mantém o cookie. */
  logar(email: string, senha?: string): Promise<Agente>;
  fechar(): Promise<void>;
}

/** Sobe a aplicação completa sobre um banco exclusivo deste arquivo de teste. */
export async function criarAmbiente(extras: Record<string, string> = {}): Promise<Ambiente> {
  const urlAdmin = inject('urlAdminBanco');
  const { url, nome } = await criarBancoIsolado(urlAdmin);
  const env = carregarEnv({
    NODE_ENV: 'test',
    DATABASE_URL: url,
    DOCS_HABILITADA: 'false',
    LOGIN_LIMITE_POR_MINUTO: '1000',
    ...extras,
  });
  const app = await criarApp(env);
  await app.init();
  const banco = criarBanco(url, 2);

  return {
    app,
    banco,
    anonimo: () => request.agent(app.getHttpServer()),
    async logar(email, senha = SENHA_PADRAO) {
      const agente = request.agent(app.getHttpServer());
      const r = await agente.post(`${API}/auth/login`).send({ email, senha });
      if (r.status !== 200)
        throw new Error(`Login de ${email} falhou: ${r.status} ${JSON.stringify(r.body)}`);
      return agente;
    },
    async fechar() {
      await app.close();
      await banco.$client.end();
      await removerBanco(urlAdmin, nome);
    },
  };
}

/* ── Fábricas de dados ───────────────────────────────────────────────────── */

let hashPadrao: Promise<string> | undefined;
const hashDaSenhaPadrao = () => (hashPadrao ??= gerarHashSenha(SENHA_PADRAO));

export interface EmpresaTeste {
  empresaId: string;
  lojaIds: string[];
}

export async function criarEmpresa(
  banco: Banco,
  opcoes: { nome?: string; lojas?: string[] } = {},
): Promise<EmpresaTeste> {
  const [empresa] = await banco
    .insert(empresas)
    .values({ nome: opcoes.nome ?? 'Empresa Teste' })
    .returning();
  const codigos = opcoes.lojas ?? ['L01'];
  const criadas = await banco
    .insert(lojas)
    .values(codigos.map((codigo) => ({ empresaId: empresa!.id, codigo, nome: `Loja ${codigo}` })))
    .returning();
  await garantirPadroesEmpresa(banco, empresa!.id);
  // Mantém a ordem dos códigos informados.
  const porCodigo = new Map(criadas.map((l) => [l.codigo, l.id]));
  return { empresaId: empresa!.id, lojaIds: codigos.map((c) => porCodigo.get(c)!) };
}

let sequencia = 0;

export async function criarUsuario(
  banco: Banco,
  opcoes: { empresaId: string; papel: Papel; lojaIds?: string[]; email?: string; ativo?: boolean },
): Promise<{ id: string; email: string }> {
  const email = opcoes.email ?? `${opcoes.papel.toLowerCase()}${++sequencia}@teste.local`;
  const [usuario] = await banco
    .insert(usuarios)
    .values({
      empresaId: opcoes.empresaId,
      nome: `${opcoes.papel} ${sequencia}`,
      email,
      senhaHash: await hashDaSenhaPadrao(),
      papel: opcoes.papel,
      ativo: opcoes.ativo ?? true,
    })
    .returning();
  if (opcoes.lojaIds?.length) {
    await banco
      .insert(usuariosLojas)
      .values(opcoes.lojaIds.map((lojaId) => ({ usuarioId: usuario!.id, lojaId })));
  }
  return { id: usuario!.id, email };
}
