/**
 * Carga inicial: cria a primeira empresa, a primeira loja e o administrador.
 * Só age se ainda não existe nenhuma empresa (pode ser executado mais de uma vez).
 *
 *   pnpm db:seed      (lê SEED_* e DATABASE_URL do .env na raiz)
 */
import { emailSchema, nomeSchema, senhaSchema } from '@loja/shared';
import { z } from 'zod';
import { criarBanco } from '../db/banco.js';
import { garantirPadroesEmpresa } from '../db/dados/padroes-empresa.js';
import { auditoria, empresas, lojas, usuarios } from '../db/schema/index.js';
import { gerarHashSenha } from '../modulos/auth/senhas.js';

const SENHA_EXEMPLO = 'troque-esta-senha';

const entrada = z
  .object({
    DATABASE_URL: z.string().min(1),
    NODE_ENV: z.string().default('development'),
    SEED_EMPRESA_NOME: nomeSchema.default('Minha Loja de Capinhas'),
    SEED_LOJA_NOME: nomeSchema.default('Loja Principal'),
    SEED_ADMIN_NOME: nomeSchema.default('Administrador'),
    SEED_ADMIN_EMAIL: emailSchema,
    SEED_ADMIN_SENHA: senhaSchema,
  })
  .safeParse(process.env);

if (!entrada.success) {
  console.error('Variáveis inválidas para a carga inicial:');
  for (const i of entrada.error.issues) console.error(`  - ${i.path.join('.')}: ${i.message}`);
  process.exit(1);
}
const cfg = entrada.data;

if (cfg.NODE_ENV === 'production' && cfg.SEED_ADMIN_SENHA === SENHA_EXEMPLO) {
  console.error('Em produção, defina SEED_ADMIN_SENHA com uma senha própria.');
  process.exit(1);
}

const banco = criarBanco(cfg.DATABASE_URL, 1);
try {
  const existentes = await banco.$count(empresas);
  if (existentes > 0) {
    // Empresas já existentes recebem os cadastros iniciais que ainda não tiverem.
    const todas = await banco.select({ id: empresas.id }).from(empresas);
    await banco.transaction(async (tx) => {
      for (const e of todas) await garantirPadroesEmpresa(tx, e.id);
    });
    console.log('Empresa já cadastrada; cadastros iniciais conferidos.');
  } else {
    const senhaHash = await gerarHashSenha(cfg.SEED_ADMIN_SENHA);
    await banco.transaction(async (tx) => {
      const [empresa] = await tx
        .insert(empresas)
        .values({ nome: cfg.SEED_EMPRESA_NOME })
        .returning();
      const [loja] = await tx
        .insert(lojas)
        .values({ empresaId: empresa!.id, nome: cfg.SEED_LOJA_NOME, codigo: 'L01' })
        .returning();
      const [admin] = await tx
        .insert(usuarios)
        .values({
          empresaId: empresa!.id,
          nome: cfg.SEED_ADMIN_NOME,
          email: cfg.SEED_ADMIN_EMAIL,
          senhaHash,
          papel: 'ADMIN',
        })
        .returning();
      await garantirPadroesEmpresa(tx, empresa!.id);
      await tx.insert(auditoria).values([
        {
          empresaId: empresa!.id,
          entidade: 'empresa',
          entidadeId: empresa!.id,
          acao: 'CRIAR',
          depois: { nome: empresa!.nome },
        },
        {
          empresaId: empresa!.id,
          entidade: 'loja',
          entidadeId: loja!.id,
          acao: 'CRIAR',
          depois: { nome: loja!.nome, codigo: loja!.codigo },
        },
        {
          empresaId: empresa!.id,
          entidade: 'usuario',
          entidadeId: admin!.id,
          acao: 'CRIAR',
          depois: { nome: admin!.nome, email: admin!.email, papel: 'ADMIN' },
        },
      ]);
    });
    console.log(`Empresa "${cfg.SEED_EMPRESA_NOME}" e loja "${cfg.SEED_LOJA_NOME}" criadas.`);
    console.log(`Administrador: ${cfg.SEED_ADMIN_EMAIL}`);
    if (cfg.SEED_ADMIN_SENHA === SENHA_EXEMPLO) {
      console.log('Atenção: a senha é a de exemplo do .env.example. Troque após o primeiro login.');
    }
  }
} finally {
  await banco.$client.end();
}
