import { Inject, Injectable } from '@nestjs/common';
import {
  type AcaoAutorizacao,
  type AutorizacaoDto,
  MINUTOS_AUTORIZACAO,
  PERMISSAO_DA_ACAO,
  type PedirAutorizacao,
  ROTULOS_ACAO_AUTORIZACAO,
  temPermissao,
} from '@loja/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Contexto } from '../../comum/contexto.js';
import { ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import { autorizacoes, usuarios } from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { conferirSenha, hashFicticio } from '../auth/senhas.js';
import { exigirLoja } from '../estoque/comum.js';
import { LojasService } from '../organizacao/lojas.service.js';

/** "desconto acima do limite e saldo negativo" */
function listaAcoes(acoes: AcaoAutorizacao[]): string {
  const nomes = acoes.map((a) => ROTULOS_ACAO_AUTORIZACAO[a]);
  return nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}` : nomes[0]!;
}

/** A operação precisa de algo que o usuário não pode fazer sozinho. */
export function erroAutorizacaoNecessaria(acoes: AcaoAutorizacao[], motivo: string) {
  return new ErroRegraNegocio(
    'AUTORIZACAO_NECESSARIA',
    `${motivo} Peça a autorização de um gerente.`,
    { acoes },
  );
}

/**
 * Autorização do gerente no caixa do vendedor: o gerente digita e-mail e senha, e a liberação
 * vale para UMA operação de quem pediu, na loja em que pediu, por poucos minutos. Quem liberou
 * fica gravado na venda (desconto, cancelamento) e na movimentação (saldo negativo).
 */
@Injectable()
export class AutorizacoesService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly lojas: LojasService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async conceder(ctx: Contexto, dados: PedirAutorizacao): Promise<AutorizacaoDto> {
    const lojaId = exigirLoja(ctx);
    const [gerente] = await this.banco
      .select({
        id: usuarios.id,
        nome: usuarios.nome,
        empresaId: usuarios.empresaId,
        papel: usuarios.papel,
        ativo: usuarios.ativo,
        senhaHash: usuarios.senhaHash,
      })
      .from(usuarios)
      .where(and(eq(usuarios.email, dados.email), eq(usuarios.empresaId, ctx.empresaId)));
    // Sempre confere uma senha, para o tempo de resposta não revelar quais e-mails existem.
    const senhaOk = await conferirSenha(gerente?.senhaHash ?? (await hashFicticio()), dados.senha);
    if (!gerente || !senhaOk || !gerente.ativo) {
      if (gerente) {
        await this.auditoria.registrar(this.banco, ctx, {
          entidade: 'autorizacao',
          acao: 'AUTORIZACAO_NEGADA',
          depois: {
            autorizadorId: gerente.id,
            acoes: dados.acoes,
            motivo: senhaOk ? 'usuário inativo' : 'senha incorreta',
          },
        });
      }
      throw new ErroRegraNegocio('AUTORIZACAO_NEGADA', 'E-mail ou senha incorretos.');
    }
    const semPermissao = dados.acoes.filter(
      (a) => !temPermissao(gerente.papel, PERMISSAO_DA_ACAO[a]),
    );
    if (semPermissao.length > 0) {
      throw new ErroRegraNegocio(
        'AUTORIZACAO_NEGADA',
        `${gerente.nome} não pode autorizar ${listaAcoes(semPermissao)}.`,
      );
    }
    const lojasDele = await this.lojas.acessiveis(this.banco, gerente);
    if (!lojasDele.some((l) => l.id === lojaId)) {
      throw new ErroRegraNegocio(
        'AUTORIZACAO_NEGADA',
        `${gerente.nome} não tem acesso a esta loja.`,
      );
    }
    return this.banco.transaction(async (tx) => {
      const [a] = await tx
        .insert(autorizacoes)
        .values({
          empresaId: ctx.empresaId,
          lojaId,
          solicitanteId: ctx.usuarioId,
          autorizadorId: gerente.id,
          acoes: dados.acoes,
          expiraEm: sql`now() + make_interval(mins => ${MINUTOS_AUTORIZACAO})`,
        })
        .returning({ id: autorizacoes.id, expiraEm: autorizacoes.expiraEm });
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'autorizacao',
        entidadeId: a!.id,
        acao: 'AUTORIZAR',
        depois: { autorizadorId: gerente.id, acoes: dados.acoes },
      });
      return {
        id: a!.id,
        autorizador: { id: gerente.id, nome: gerente.nome },
        acoes: dados.acoes,
        expiraEm: a!.expiraEm.toISOString(),
      };
    });
  }

  /**
   * Confere (e trava) a autorização para estas ações. Devolve quem autorizou. A marcação de
   * uso vem depois, em `registrarUso`, na mesma transação — se a operação falhar, a
   * autorização continua valendo para a nova tentativa.
   */
  async travar(tx: Executor, ctx: Contexto, id: string, acoes: AcaoAutorizacao[]): Promise<string> {
    const [a] = await tx
      .select({
        autorizadorId: autorizacoes.autorizadorId,
        acoes: autorizacoes.acoes,
        usadaEm: autorizacoes.usadaEm,
        valida: sql<boolean>`${autorizacoes.expiraEm} > now()`,
      })
      .from(autorizacoes)
      .where(
        and(
          eq(autorizacoes.id, id),
          eq(autorizacoes.empresaId, ctx.empresaId),
          eq(autorizacoes.lojaId, exigirLoja(ctx)),
          eq(autorizacoes.solicitanteId, ctx.usuarioId),
        ),
      )
      .for('update');
    if (!a) throw new ErroRegraNegocio('AUTORIZACAO_INVALIDA', 'Autorização não encontrada.');
    if (a.usadaEm) {
      throw new ErroRegraNegocio(
        'AUTORIZACAO_INVALIDA',
        'Esta autorização já foi usada. Peça outra ao gerente.',
      );
    }
    if (!a.valida) {
      throw new ErroRegraNegocio(
        'AUTORIZACAO_INVALIDA',
        `A autorização expirou (vale ${MINUTOS_AUTORIZACAO} minutos). Peça outra ao gerente.`,
      );
    }
    const faltam = acoes.filter((x) => !a.acoes.includes(x));
    if (faltam.length > 0) {
      throw erroAutorizacaoNecessaria(acoes, `A autorização não inclui ${listaAcoes(faltam)}.`);
    }
    return a.autorizadorId;
  }

  async registrarUso(tx: Executor, id: string, vendaId: string): Promise<void> {
    await tx
      .update(autorizacoes)
      .set({ usadaEm: sql`now()`, vendaId })
      .where(eq(autorizacoes.id, id));
  }
}
