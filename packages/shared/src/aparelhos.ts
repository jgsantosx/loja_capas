import { z } from 'zod';
import { booleanoConsultaSchema, idSchema, paginacaoSchema } from './comum.js';
import { nomeCadastroSchema } from './texto.js';

/*
 * Catálogo de aparelhos.
 * Itens "padrão" vêm do catálogo mantido pelo sistema (iguais para todas as empresas) e não
 * podem ser alterados pela loja. A loja pode cadastrar marcas e modelos próprios e acrescentar
 * apelidos de busca a qualquer modelo.
 */

export const apelidoSchema = z.string().trim().min(1).max(40);
const anoSchema = z.number().int().min(2000).max(2100);

export const filtroMarcasAparelhoSchema = z.object({
  busca: z.string().trim().max(80).optional(),
  ativo: booleanoConsultaSchema.optional(),
});
export type FiltroMarcasAparelho = z.infer<typeof filtroMarcasAparelhoSchema>;

export const criarMarcaAparelhoSchema = z.object({ nome: nomeCadastroSchema }).strict();
export type CriarMarcaAparelho = z.infer<typeof criarMarcaAparelhoSchema>;

export const atualizarMarcaAparelhoSchema = z
  .object({ nome: nomeCadastroSchema, ativo: z.boolean() })
  .partial()
  .strict();
export type AtualizarMarcaAparelho = z.infer<typeof atualizarMarcaAparelhoSchema>;

export const filtroModelosSchema = paginacaoSchema.extend({
  /** Texto livre: nome do modelo, marca ou apelido. Ignora acentos, maiúsculas e espaços. */
  busca: z.string().trim().max(80).optional(),
  marcaAparelhoId: idSchema.optional(),
  conectorId: idSchema.optional(),
  ativo: booleanoConsultaSchema.optional(),
});
export type FiltroModelos = z.infer<typeof filtroModelosSchema>;

export const criarModeloSchema = z
  .object({
    marcaAparelhoId: idSchema,
    nome: nomeCadastroSchema,
    conectorId: idSchema.nullable().default(null),
    ano: anoSchema.nullable().default(null),
    apelidos: z.array(apelidoSchema).max(20).default([]),
  })
  .strict();
export type CriarModelo = z.infer<typeof criarModeloSchema>;

export const atualizarModeloSchema = z
  .object({
    nome: nomeCadastroSchema,
    conectorId: idSchema.nullable(),
    ano: anoSchema.nullable(),
    ativo: z.boolean(),
  })
  .partial()
  .strict();
export type AtualizarModelo = z.infer<typeof atualizarModeloSchema>;

export const criarApelidoSchema = z.object({ apelido: apelidoSchema }).strict();
export type CriarApelido = z.infer<typeof criarApelidoSchema>;

export interface ConectorDto {
  id: string;
  nome: string;
}

export interface MarcaAparelhoDto {
  id: string;
  nome: string;
  ativo: boolean;
  /** Item do catálogo padrão (somente leitura para a loja). */
  padrao: boolean;
}

export interface ApelidoModeloDto {
  id: string;
  apelido: string;
  padrao: boolean;
}

export interface ModeloAparelhoDto {
  id: string;
  nome: string;
  marca: { id: string; nome: string };
  conector: ConectorDto | null;
  ano: number | null;
  ativo: boolean;
  padrao: boolean;
  apelidos: ApelidoModeloDto[];
}
