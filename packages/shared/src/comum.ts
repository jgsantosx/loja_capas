import { z } from 'zod';

export const idSchema = z.uuid();

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'E-mail inválido' }));

/** Política mínima de senha: 8 a 128 caracteres. */
export const senhaSchema = z
  .string()
  .min(8, 'A senha deve ter no mínimo 8 caracteres')
  .max(128, 'A senha deve ter no máximo 128 caracteres');

export const nomeSchema = z.string().trim().min(2).max(120);

/** Aceita "true"/"false" vindos da query string. */
export const booleanoConsultaSchema = z.enum(['true', 'false']).transform((v) => v === 'true');

export const paginacaoSchema = z.object({
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(100).default(20),
});
export type Paginacao = z.infer<typeof paginacaoSchema>;

export interface Pagina<T> {
  itens: T[];
  total: number;
  pagina: number;
  porPagina: number;
}

/** Formato de toda resposta de erro da API. */
export interface RespostaErro {
  erro: {
    codigo: string;
    mensagem: string;
    detalhes?: unknown;
  };
}

export interface ErroCampo {
  campo: string;
  mensagem: string;
}
