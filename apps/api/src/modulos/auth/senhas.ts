import { Algorithm, hash, verify } from '@node-rs/argon2';
import { randomBytes } from 'node:crypto';

/** Parâmetros mínimos recomendados pela OWASP para Argon2id (19 MiB, 2 iterações). */
const OPCOES = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

export function gerarHashSenha(senha: string): Promise<string> {
  return hash(senha, OPCOES);
}

export async function conferirSenha(hashGravado: string, senha: string): Promise<boolean> {
  try {
    return await verify(hashGravado, senha);
  } catch {
    return false;
  }
}

let ficticio: Promise<string> | undefined;

/**
 * Hash usado quando o e-mail não existe: o login gasta o mesmo tempo com ou sem usuário,
 * para que o tempo de resposta não revele quais e-mails estão cadastrados (regra A3).
 */
export function hashFicticio(): Promise<string> {
  ficticio ??= gerarHashSenha(randomBytes(16).toString('hex'));
  return ficticio;
}
