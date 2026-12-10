import { lerPreco } from '@loja/shared';

/** Centavos → texto para editar ("49,90"). */
export function textoPreco(centavos: number | null | undefined): string {
  return centavos === null || centavos === undefined
    ? ''
    : (centavos / 100).toFixed(2).replace('.', ',');
}

/** Validação de campo de preço no formulário (vazio só se `opcional`). */
export function validarPreco(texto: string, opcional = false): string | null {
  if (texto.trim() === '') return opcional ? null : 'Informe o preço';
  return lerPreco(texto) === null ? 'Valor inválido (ex.: 49,90)' : null;
}

/** Texto do formulário → centavos (`null` se vazio). */
export function precoDoTexto(texto: string): number | null {
  return texto.trim() === '' ? null : lerPreco(texto);
}
