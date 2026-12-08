import { Body, Param, type PipeTransform, Query } from '@nestjs/common';
import { ApiBody, ApiParam, ApiQuery } from '@nestjs/swagger';
import { z } from 'zod';

/**
 * Validação com Zod + documentação OpenAPI gerada a partir do mesmo schema.
 * Uso:  criar(@CorpoValidado(criarUsuarioSchema) dados: CriarUsuario)
 */

class PipeZod<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(valor: unknown): z.output<T> {
    // Lança ZodError; o FiltroErros responde 400 com os campos inválidos.
    return this.schema.parse(valor);
  }
}

type JsonSchema = Record<string, unknown> & { properties?: Record<string, JsonSchema> };

function paraOpenApi(schema: z.ZodType): JsonSchema {
  return z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    io: 'input',
    unrepresentable: 'any',
  }) as JsonSchema;
}

function descritor(alvo: object, chave: string | symbol | undefined): PropertyDescriptor {
  return Object.getOwnPropertyDescriptor(alvo, chave!)!;
}

export function CorpoValidado(schema: z.ZodType): ParameterDecorator {
  return (alvo, chave, indice) => {
    Body(new PipeZod(schema))(alvo, chave, indice);
    ApiBody({ schema: paraOpenApi(schema) })(alvo, chave!, descritor(alvo, chave));
  };
}

export function ConsultaValidada(schema: z.ZodType): ParameterDecorator {
  return (alvo, chave, indice) => {
    Query(new PipeZod(schema))(alvo, chave, indice);
    const json = paraOpenApi(schema);
    const obrigatorios = new Set((json.required as string[] | undefined) ?? []);
    for (const [nome, prop] of Object.entries(json.properties ?? {})) {
      ApiQuery({ name: nome, required: obrigatorios.has(nome), schema: prop })(
        alvo,
        chave!,
        descritor(alvo, chave),
      );
    }
  };
}

/** Parâmetro de rota `:nome` validado como UUID. */
export function ParamId(nome = 'id'): ParameterDecorator {
  return (alvo, chave, indice) => {
    Param(nome, new PipeZod(z.uuid({ message: 'Identificador inválido' })))(alvo, chave, indice);
    ApiParam({ name: nome, schema: { type: 'string', format: 'uuid' } })(
      alvo,
      chave!,
      descritor(alvo, chave),
    );
  };
}
