import { z } from 'zod';
import { emailSchema, idSchema, senhaSchema } from './comum.js';
import type { LojaDto } from './organizacao.js';
import type { Papel, Permissao } from './permissoes.js';

export const loginSchema = z
  .object({
    email: emailSchema,
    // No login não se aplica a política de tamanho: só a do cadastro.
    senha: z.string().min(1).max(128),
  })
  .strict();
export type Login = z.infer<typeof loginSchema>;

export const trocarSenhaSchema = z
  .object({
    senhaAtual: z.string().min(1).max(128),
    novaSenha: senhaSchema,
  })
  .strict();
export type TrocarSenha = z.infer<typeof trocarSenhaSchema>;

export const selecionarLojaSchema = z.object({ lojaId: idSchema }).strict();
export type SelecionarLoja = z.infer<typeof selecionarLojaSchema>;

/** O que a interface recebe ao logar e em GET /auth/sessao. */
export interface SessaoDto {
  usuario: { id: string; nome: string; email: string; papel: Papel };
  empresa: { id: string; nome: string };
  /** Loja em que o usuário está operando. `null` quando ele tem várias e ainda não escolheu. */
  lojaAtiva: Pick<LojaDto, 'id' | 'nome' | 'codigo'> | null;
  lojas: Pick<LojaDto, 'id' | 'nome' | 'codigo'>[];
  permissoes: Permissao[];
}
