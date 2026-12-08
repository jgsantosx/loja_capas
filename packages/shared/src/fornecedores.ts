import { z } from 'zod';
import { booleanoConsultaSchema, emailSchema, paginacaoSchema } from './comum.js';
import { documentoSchema, type TipoDocumento } from './documentos.js';
import { cepSchema, opcionalVazio, telefoneSchema, textoOpcional, UFS, type Uf } from './texto.js';

/**
 * Campos opcionais aceitam `null` ou string vazia para "sem valor".
 * O documento é opcional (há fornecedores informais), mas, se informado, precisa ser
 * CPF ou CNPJ válido e único na empresa.
 */
const campos = {
  razaoSocial: z.string().trim().min(2).max(150),
  nomeFantasia: textoOpcional(150),
  documento: opcionalVazio(documentoSchema),
  telefone: opcionalVazio(telefoneSchema),
  whatsapp: opcionalVazio(telefoneSchema),
  email: opcionalVazio(emailSchema),
  cep: opcionalVazio(cepSchema),
  logradouro: textoOpcional(150),
  numero: textoOpcional(20),
  complemento: textoOpcional(80),
  bairro: textoOpcional(80),
  cidade: textoOpcional(80),
  uf: opcionalVazio(z.enum(UFS)),
  observacoes: textoOpcional(2000),
};

export const criarFornecedorSchema = z
  .object(campos)
  .partial()
  .required({ razaoSocial: true })
  .strict();
export type CriarFornecedor = z.infer<typeof criarFornecedorSchema>;

export const atualizarFornecedorSchema = z
  .object({ ...campos, ativo: z.boolean() })
  .partial()
  .strict();
export type AtualizarFornecedor = z.infer<typeof atualizarFornecedorSchema>;

export const filtroFornecedoresSchema = paginacaoSchema.extend({
  /** Razão social, nome fantasia, cidade ou CPF/CNPJ (com ou sem pontuação). */
  busca: z.string().trim().max(150).optional(),
  ativo: booleanoConsultaSchema.optional(),
});
export type FiltroFornecedores = z.infer<typeof filtroFornecedoresSchema>;

export interface FornecedorDto {
  id: string;
  razaoSocial: string;
  nomeFantasia: string | null;
  /** Derivado do documento: CPF → pessoa física, CNPJ → jurídica. */
  tipoDocumento: TipoDocumento | null;
  documento: string | null;
  telefone: string | null;
  whatsapp: string | null;
  email: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: Uf | null;
  observacoes: string | null;
  ativo: boolean;
  criadoEm: string;
}
