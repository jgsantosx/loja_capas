import { z } from 'zod';

const booleanoOpcional = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');
const booleano = (padrao: boolean) => booleanoOpcional.default(padrao);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORTA: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL é obrigatória'),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    SESSAO_DURACAO_HORAS: z.coerce.number().int().min(1).max(720).default(12),
    COOKIE_SEGURO: booleano(false),
    CONFIAR_PROXY: booleano(false),
    LOGIN_LIMITE_POR_MINUTO: z.coerce.number().int().min(1).max(1000).default(10),
    /** Documentação em /api/docs. Sem a variável: desligada em produção, ligada fora dela. */
    DOCS_HABILITADA: booleanoOpcional.optional(),
    /** Pasta da interface compilada (apps/web/dist). Se informada, a API também serve as telas. */
    WEB_DIST: z.string().min(1).optional(),
  })
  .transform((env) => ({
    ...env,
    DOCS_HABILITADA: env.DOCS_HABILITADA ?? env.NODE_ENV !== 'production',
  }));

export type Env = z.infer<typeof envSchema>;

/** Token de injeção da configuração validada. */
export const ENV = Symbol('ENV');

export function carregarEnv(fonte: Record<string, string | undefined> = process.env): Env {
  const resultado = envSchema.safeParse(fonte);
  if (!resultado.success) {
    const problemas = resultado.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Configuração inválida:\n${problemas}`);
  }
  const env = resultado.data;
  if (env.NODE_ENV === 'production' && !env.COOKIE_SEGURO) {
    throw new Error('Em produção, COOKIE_SEGURO deve ser true (exige HTTPS).');
  }
  return env;
}
