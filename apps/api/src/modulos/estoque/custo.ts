/**
 * Regras puras de custo (C1, C2). Custos em centavos com 4 casas decimais, guardados no banco
 * como NUMERIC(14,4). Aqui viram inteiros em décimos de milésimo de centavo (`bigint`), para
 * que a média ponderada seja exata e o arredondamento, previsível.
 */
export type Custo = bigint;

const ESCALA = 10_000n;

/** "1234.5678" (como o PostgreSQL devolve NUMERIC) → 12345678n. */
export function custoDoBanco(texto: string): Custo {
  const negativo = texto.startsWith('-');
  const [inteira = '0', fracao = ''] = texto.replace('-', '').split('.');
  const valor = BigInt(inteira) * ESCALA + BigInt((fracao + '0000').slice(0, 4));
  return negativo ? -valor : valor;
}

/** 12345678n → "1234.5678" (para gravar em NUMERIC). */
export function custoParaBanco(custo: Custo): string {
  const negativo = custo < 0n;
  const abs = negativo ? -custo : custo;
  const texto = `${abs / ESCALA}.${(abs % ESCALA).toString().padStart(4, '0')}`;
  return negativo ? `-${texto}` : texto;
}

/** Para a resposta da API: centavos com até 4 casas (1234.5678). */
export function custoParaNumero(custo: Custo): number {
  return Number(custo) / Number(ESCALA);
}

export function custoDeCentavos(centavos: number): Custo {
  return BigInt(centavos) * ESCALA;
}

/**
 * Custo em centavos inteiros, arredondando a metade para longe do zero (como o `round` do
 * PostgreSQL). Usado no custo de cada linha (item vendido, movimentação) antes de somar.
 */
export function centavosDoCusto(custo: Custo): number {
  const negativo = custo < 0n;
  const centavos = ((negativo ? -custo : custo) + ESCALA / 2n) / ESCALA;
  return Number(negativo ? -centavos : centavos);
}

/** Divisão arredondando metade para cima (numerador ≥ 0, denominador > 0). */
function dividir(numerador: bigint, denominador: bigint): bigint {
  return (numerador * 2n + denominador) / (denominador * 2n);
}

/**
 * Custo médio depois de uma entrada (regra C1): média ponderada entre o saldo anterior e o que
 * entrou. Se o saldo anterior era zero ou negativo, o custo médio passa a ser o da entrada.
 */
export function mediaAposEntrada(
  saldoAnterior: number,
  custoMedio: Custo,
  quantidade: number,
  custoUnitario: Custo,
): Custo {
  if (saldoAnterior <= 0) return custoUnitario;
  const saldo = BigInt(saldoAnterior);
  const q = BigInt(quantidade);
  return dividir(saldo * custoMedio + q * custoUnitario, saldo + q);
}

/**
 * Custo médio depois de desfazer uma entrada (estorno): tira da média as unidades que entraram,
 * pelo custo delas. Se não sobra saldo, ou se a conta ficaria negativa (as unidades caras já
 * saíram), o custo médio fica como está.
 */
export function mediaAposRemoverEntrada(
  saldoAnterior: number,
  custoMedio: Custo,
  quantidade: number,
  custoUnitario: Custo,
): Custo {
  const restante = BigInt(saldoAnterior - quantidade);
  if (restante <= 0n) return custoMedio;
  const numerador = BigInt(saldoAnterior) * custoMedio - BigInt(quantidade) * custoUnitario;
  return numerador < 0n ? custoMedio : dividir(numerador, restante);
}
