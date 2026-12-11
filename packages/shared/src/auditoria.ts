import { z } from 'zod';
import { idSchema, paginacaoSchema } from './comum.js';

export const ACOES_AUDITORIA = [
  'CRIAR',
  'ATUALIZAR',
  'LOGIN',
  'LOGIN_FALHOU',
  'LOGOUT',
  'TROCAR_SENHA',
  'REDEFINIR_SENHA',
  'EXCLUIR',
  /** Gerente liberou uma operação no caixa de outro usuário (Fase 4). */
  'AUTORIZAR',
  'AUTORIZACAO_NEGADA',
] as const;
export type AcaoAuditoria = (typeof ACOES_AUDITORIA)[number];

export const filtroAuditoriaSchema = paginacaoSchema
  .extend({
    entidade: z.string().trim().max(60).optional(),
    entidadeId: idSchema.optional(),
    usuarioId: idSchema.optional(),
    acao: z.enum(ACOES_AUDITORIA).optional(),
    de: z.coerce.date().optional(),
    ate: z.coerce.date().optional(),
  })
  .refine((f) => !f.de || !f.ate || f.de <= f.ate, {
    message: 'A data inicial deve ser anterior à final',
    path: ['de'],
  });
export type FiltroAuditoria = z.infer<typeof filtroAuditoriaSchema>;

export interface RegistroAuditoriaDto {
  id: string;
  entidade: string;
  entidadeId: string | null;
  acao: AcaoAuditoria;
  antes: Record<string, unknown> | null;
  depois: Record<string, unknown> | null;
  usuario: { id: string; nome: string } | null;
  ip: string | null;
  criadoEm: string;
}
