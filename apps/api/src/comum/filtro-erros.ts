import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ErroCampo, RespostaErro } from '@loja/shared';
import { DrizzleQueryError } from 'drizzle-orm';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { MENSAGENS_DUPLICIDADE } from './duplicidade.js';
import { ErroAplicacao } from './erros.js';

const CODIGOS_HTTP: Partial<Record<number, string>> = {
  400: 'REQUISICAO_INVALIDA',
  401: 'NAO_AUTENTICADO',
  403: 'SEM_PERMISSAO',
  404: 'NAO_ENCONTRADO',
  405: 'METODO_NAO_PERMITIDO',
  413: 'CONTEUDO_GRANDE_DEMAIS',
  415: 'TIPO_NAO_SUPORTADO',
  429: 'MUITAS_TENTATIVAS',
};

/**
 * Mensagens para erros que não vêm dos nossos serviços. Um 400 aqui só pode vir do leitor de
 * JSON do Nest, porque a validação de campos responde pelo ZodError.
 */
const MENSAGENS_HTTP: Partial<Record<number, string>> = {
  400: 'Corpo da requisição inválido (JSON malformado).',
  404: 'Recurso não encontrado.',
  413: 'Conteúdo grande demais.',
  429: 'Muitas tentativas. Aguarde um minuto e tente novamente.',
};

interface ErroPostgres {
  code: string;
  constraint?: string;
  detail?: string;
}

/** O Drizzle embrulha o erro do driver em `cause`; procura o erro do Postgres na cadeia. */
function erroPostgres(erro: unknown): ErroPostgres | null {
  let atual: unknown = erro;
  for (let i = 0; i < 3 && atual; i++) {
    if (
      typeof atual === 'object' &&
      'code' in atual &&
      typeof atual.code === 'string' &&
      'severity' in atual
    ) {
      return atual as ErroPostgres;
    }
    atual = (atual as { cause?: unknown }).cause;
  }
  return null;
}

/**
 * Texto do erro inesperado para o log. A mensagem (e a pilha) de `DrizzleQueryError` traz os
 * parâmetros da consulta — e-mail, nome, CPF/CNPJ, hash de senha (LGPD) —, então dela só vão o
 * SQL e a causa (código e mensagem do Postgres). O `detail` do Postgres também fica de fora,
 * porque costuma repetir os valores da linha.
 */
export function textoDoLog(erro: unknown): string {
  if (erro instanceof DrizzleQueryError) {
    const causa = erro.cause as { code?: unknown; message?: unknown } | undefined;
    const codigo = typeof causa?.code === 'string' ? ` [${causa.code}]` : '';
    const mensagem = typeof causa?.message === 'string' ? causa.message : 'sem causa informada';
    return `Falha na consulta ao banco${codigo}: ${mensagem}\nSQL: ${erro.query}`;
  }
  return erro instanceof Error ? (erro.stack ?? erro.message) : String(erro);
}

export function camposZod(erro: ZodError): ErroCampo[] {
  return erro.issues.map((i) => ({
    campo: i.path.map(String).join('.') || '(corpo)',
    mensagem: i.message,
  }));
}

@Catch()
export class FiltroErros implements ExceptionFilter {
  private readonly logger = new Logger('Erros');

  catch(erro: unknown, host: ArgumentsHost): void {
    const resposta = host.switchToHttp().getResponse<Response>();
    const [status, corpo] = this.converter(erro);
    resposta.status(status).json(corpo);
  }

  private converter(erro: unknown): [number, RespostaErro] {
    if (erro instanceof ErroAplicacao) {
      return [
        erro.status,
        { erro: { codigo: erro.codigo, mensagem: erro.message, detalhes: erro.detalhes } },
      ];
    }

    if (erro instanceof ZodError) {
      return [
        400,
        {
          erro: {
            codigo: 'VALIDACAO',
            mensagem: 'Dados inválidos.',
            detalhes: camposZod(erro),
          },
        },
      ];
    }

    if (erro instanceof HttpException) {
      const status = erro.getStatus();
      return [
        status,
        {
          erro: {
            codigo: CODIGOS_HTTP[status] ?? `HTTP_${status}`,
            mensagem: MENSAGENS_HTTP[status] ?? erro.message,
          },
        },
      ];
    }

    const pg = erroPostgres(erro);
    // 23505: índice único; 23P01: restrição de exclusão (ex.: código de barras em outro produto).
    if (pg?.code === '23505' || pg?.code === '23P01') {
      return [
        409,
        {
          erro: {
            codigo: 'DUPLICIDADE',
            mensagem:
              (pg.constraint && (MENSAGENS_DUPLICIDADE as Record<string, string>)[pg.constraint]) ??
              'Registro duplicado.',
          },
        },
      ];
    }
    if (pg?.code === '23514') {
      return [
        400,
        {
          erro: { codigo: 'VALOR_INVALIDO', mensagem: 'Valor fora das regras do cadastro.' },
        },
      ];
    }
    if (pg?.code === '23503') {
      return [
        409,
        {
          erro: {
            codigo: 'REFERENCIA_INVALIDA',
            mensagem: 'O registro referencia outro que não existe ou está em uso.',
          },
        },
      ];
    }

    this.logger.error(textoDoLog(erro));
    return [
      HttpStatus.INTERNAL_SERVER_ERROR,
      { erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno. Tente novamente.' } },
    ];
  }
}
