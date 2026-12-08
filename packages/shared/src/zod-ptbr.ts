import { z } from 'zod';

/**
 * Mensagens de validação em português do Brasil.
 * O Zod traz apenas o locale de Portugal ("Demasiado pequeno…"), por isso este mapa próprio.
 */

const TIPOS: Record<string, string> = {
  string: 'texto',
  number: 'número',
  int: 'número inteiro',
  boolean: 'verdadeiro/falso',
  array: 'lista',
  object: 'objeto',
  date: 'data',
  bigint: 'número inteiro',
};

const FORMATOS: Record<string, string> = {
  email: 'E-mail inválido',
  uuid: 'Identificador inválido',
  url: 'URL inválida',
  datetime: 'Data e hora inválidas',
  date: 'Data inválida',
  regex: 'Formato inválido',
};

function plural(n: number | bigint, singular: string, pluralForma: string): string {
  return Number(n) === 1 ? singular : pluralForma;
}

export const mapaErrosPtBr: z.core.$ZodErrorMap = (issue) => {
  switch (issue.code) {
    case 'invalid_type': {
      if (issue.input === undefined || issue.input === null) return 'Campo obrigatório';
      return `Tipo inválido: esperado ${TIPOS[issue.expected] ?? issue.expected}`;
    }
    case 'too_small': {
      const { minimum, inclusive, origin } = issue;
      if (origin === 'string') {
        if (Number(minimum) <= 1) return 'Campo obrigatório';
        return `Deve ter no mínimo ${minimum} ${plural(minimum, 'caractere', 'caracteres')}`;
      }
      if (origin === 'array' || origin === 'set') {
        return `Informe no mínimo ${minimum} ${plural(minimum, 'item', 'itens')}`;
      }
      if (origin === 'date') return `A data deve ser a partir de ${String(minimum)}`;
      return inclusive ? `Deve ser maior ou igual a ${minimum}` : `Deve ser maior que ${minimum}`;
    }
    case 'too_big': {
      const { maximum, inclusive, origin } = issue;
      if (origin === 'string') {
        return `Deve ter no máximo ${maximum} ${plural(maximum, 'caractere', 'caracteres')}`;
      }
      if (origin === 'array' || origin === 'set') {
        return `Informe no máximo ${maximum} ${plural(maximum, 'item', 'itens')}`;
      }
      if (origin === 'date') return `A data deve ser até ${String(maximum)}`;
      return inclusive ? `Deve ser menor ou igual a ${maximum}` : `Deve ser menor que ${maximum}`;
    }
    case 'invalid_format':
      return FORMATOS[issue.format] ?? 'Formato inválido';
    case 'invalid_value':
      return `Valor inválido. Opções: ${issue.values.map(String).join(', ')}`;
    case 'unrecognized_keys':
      return `${plural(issue.keys.length, 'Campo não permitido', 'Campos não permitidos')}: ${issue.keys.join(', ')}`;
    case 'not_multiple_of':
      return `Deve ser múltiplo de ${issue.divisor}`;
    default:
      return 'Valor inválido';
  }
};

let configurado = false;

/** Aplica as mensagens em pt-BR globalmente. Idempotente. */
export function configurarZodPtBr(): void {
  if (configurado) return;
  z.config({ localeError: mapaErrosPtBr });
  configurado = true;
}

configurarZodPtBr();
