import { z } from 'zod';
import {
  booleanoConsultaSchema,
  emailSchema,
  idSchema,
  nomeSchema,
  paginacaoSchema,
  senhaSchema,
} from './comum.js';
import { PAPEIS, type Papel } from './permissoes.js';

/**
 * `lojaIds`: lojas em que o usuário pode operar. Obrigatório para gerente e vendedor;
 * administradores acessam todas as lojas da empresa e a lista é ignorada.
 */
export const criarUsuarioSchema = z
  .object({
    nome: nomeSchema,
    email: emailSchema,
    senha: senhaSchema,
    papel: z.enum(PAPEIS),
    lojaIds: z.array(idSchema).max(200).default([]),
  })
  .strict();
export type CriarUsuario = z.infer<typeof criarUsuarioSchema>;

export const atualizarUsuarioSchema = z
  .object({
    nome: nomeSchema,
    email: emailSchema,
    papel: z.enum(PAPEIS),
    ativo: z.boolean(),
    lojaIds: z.array(idSchema).max(200),
  })
  .partial()
  .strict();
export type AtualizarUsuario = z.infer<typeof atualizarUsuarioSchema>;

export const redefinirSenhaSchema = z.object({ novaSenha: senhaSchema }).strict();
export type RedefinirSenha = z.infer<typeof redefinirSenhaSchema>;

export const filtroUsuariosSchema = paginacaoSchema.extend({
  busca: z.string().trim().max(120).optional(),
  papel: z.enum(PAPEIS).optional(),
  ativo: booleanoConsultaSchema.optional(),
});
export type FiltroUsuarios = z.infer<typeof filtroUsuariosSchema>;

export interface UsuarioDto {
  id: string;
  nome: string;
  email: string;
  papel: Papel;
  ativo: boolean;
  lojaIds: string[];
  ultimoAcessoEm: string | null;
  criadoEm: string;
}
