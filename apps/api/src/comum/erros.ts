/**
 * Erros da aplicação. Os serviços lançam estes erros; o FiltroErros os converte no formato
 * padrão `{ erro: { codigo, mensagem, detalhes? } }`.
 */
export class ErroAplicacao extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
    readonly detalhes?: unknown,
  ) {
    super(mensagem);
    this.name = new.target.name;
  }
}

export class ErroValidacao extends ErroAplicacao {
  constructor(mensagem: string, detalhes?: unknown) {
    super(400, 'VALIDACAO', mensagem, detalhes);
  }
}

export class ErroNaoAutenticado extends ErroAplicacao {
  constructor(mensagem = 'Sessão inválida ou expirada. Faça login novamente.') {
    super(401, 'NAO_AUTENTICADO', mensagem);
  }
}

export class ErroSemPermissao extends ErroAplicacao {
  constructor(mensagem = 'Você não tem permissão para esta ação.') {
    super(403, 'SEM_PERMISSAO', mensagem);
  }
}

export class ErroNaoEncontrado extends ErroAplicacao {
  constructor(recurso: string) {
    super(404, 'NAO_ENCONTRADO', `${recurso} não encontrado(a).`);
  }
}

export class ErroConflito extends ErroAplicacao {
  constructor(mensagem: string, codigo = 'CONFLITO') {
    super(409, codigo, mensagem);
  }
}

/** Violação de regra de negócio (ex.: estoque insuficiente). */
export class ErroRegraNegocio extends ErroAplicacao {
  constructor(codigo: string, mensagem: string, detalhes?: unknown) {
    super(422, codigo, mensagem, detalhes);
  }
}
