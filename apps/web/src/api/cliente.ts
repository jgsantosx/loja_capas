/** Erro devolvido pela API no formato padrão `{ erro: { codigo, mensagem, detalhes } }`. */
export class ErroApi extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
    readonly detalhes?: unknown,
  ) {
    super(mensagem);
  }
}

export type Consulta = Record<string, string | number | boolean | null | undefined>;

interface Opcoes {
  metodo?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  corpo?: unknown;
  consulta?: Consulta;
}

/** Chama a API (mesma origem; o cookie de sessão vai junto). */
export async function api<T>(caminho: string, opcoes: Opcoes = {}): Promise<T> {
  const url = new URL(`/api/v1${caminho}`, window.location.origin);
  for (const [chave, valor] of Object.entries(opcoes.consulta ?? {})) {
    if (valor !== undefined && valor !== null && valor !== '') {
      url.searchParams.set(chave, String(valor));
    }
  }
  let resposta: Response;
  try {
    resposta = await fetch(url, {
      method: opcoes.metodo ?? 'GET',
      headers: opcoes.corpo !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ErroApi(0, 'SEM_CONEXAO', 'Sem conexão com o servidor. Verifique a internet.');
  }
  if (resposta.status === 204) return undefined as T;
  const dados = (await resposta.json().catch(() => null)) as
    (T & { erro?: { codigo: string; mensagem: string; detalhes?: unknown } }) | null;
  if (!resposta.ok) {
    throw new ErroApi(
      resposta.status,
      dados?.erro?.codigo ?? `HTTP_${resposta.status}`,
      dados?.erro?.mensagem ?? 'Falha na comunicação com o servidor.',
      dados?.erro?.detalhes,
    );
  }
  return dados as T;
}

/** Mensagem legível de qualquer erro, incluindo os campos inválidos da validação. */
export function mensagemDeErro(erro: unknown): string {
  if (erro instanceof ErroApi) {
    const campos = Array.isArray(erro.detalhes)
      ? (erro.detalhes as { campo?: string; mensagem?: string }[])
          .map((d) => (d.campo ? `${d.campo}: ${d.mensagem}` : d.mensagem))
          .filter(Boolean)
      : [];
    return campos.length > 0 ? `${erro.message} ${campos.join('; ')}` : erro.message;
  }
  return erro instanceof Error ? erro.message : 'Erro inesperado.';
}
