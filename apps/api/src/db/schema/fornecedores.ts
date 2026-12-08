import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { atualizadoEm, chavePrimaria, criadoEm } from './colunas.js';
import { empresas } from './organizacao.js';

export const fornecedores = pgTable(
  'fornecedores',
  {
    id: chavePrimaria(),
    empresaId: uuid()
      .notNull()
      .references(() => empresas.id),
    razaoSocial: text().notNull(),
    nomeFantasia: text(),
    /** CPF (11) ou CNPJ (14, pode ser alfanumérico), sem pontuação. Opcional. */
    documento: text(),
    /** Só dígitos: DDD + número. */
    telefone: text(),
    whatsapp: text(),
    email: text(),
    cep: text(),
    logradouro: text(),
    numero: text(),
    complemento: text(),
    bairro: text(),
    cidade: text(),
    uf: text(),
    observacoes: text(),
    ativo: boolean().notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('fornecedores_empresa_documento_uk')
      .on(t.empresaId, t.documento)
      .where(sql`documento is not null`),
    index('fornecedores_empresa_idx').on(t.empresaId),
    check('fornecedores_documento_ck', sql`documento ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$'`),
    check('fornecedores_uf_ck', sql`uf ~ '^[A-Z]{2}$'`),
  ],
);
