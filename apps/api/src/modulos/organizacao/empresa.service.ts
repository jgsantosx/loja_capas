import { Inject, Injectable } from '@nestjs/common';
import {
  type AtualizarEmpresa,
  type ConfiguracoesEmpresa,
  type EmpresaDto,
  resolverConfiguracoes,
} from '@loja/shared';
import { eq } from 'drizzle-orm';
import { diferencas } from '../../comum/auditoria-diff.js';
import type { Contexto } from '../../comum/contexto.js';
import { ErroNaoEncontrado } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import { empresas } from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';

type LinhaEmpresa = typeof empresas.$inferSelect;

function paraDto(e: LinhaEmpresa): EmpresaDto {
  return {
    id: e.id,
    nome: e.nome,
    documento: e.documento,
    configuracoes: resolverConfiguracoes(e.configuracoes),
  };
}

@Injectable()
export class EmpresaService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly auditoria: AuditoriaService,
  ) {}

  async obter(empresaId: string): Promise<EmpresaDto> {
    const [empresa] = await this.banco.select().from(empresas).where(eq(empresas.id, empresaId));
    if (!empresa) throw new ErroNaoEncontrado('Empresa');
    return paraDto(empresa);
  }

  /** Configurações efetivas (gravadas + padrão). Usado pelas regras de venda e reposição. */
  async configuracoes(executor: Executor, empresaId: string): Promise<ConfiguracoesEmpresa> {
    const [linha] = await executor
      .select({ configuracoes: empresas.configuracoes })
      .from(empresas)
      .where(eq(empresas.id, empresaId));
    return resolverConfiguracoes(linha?.configuracoes);
  }

  async atualizar(ctx: Contexto, dados: AtualizarEmpresa): Promise<EmpresaDto> {
    return this.banco.transaction(async (tx) => {
      const [atual] = await tx
        .select()
        .from(empresas)
        .where(eq(empresas.id, ctx.empresaId))
        .for('update');
      if (!atual) throw new ErroNaoEncontrado('Empresa');

      const [atualizada] = await tx
        .update(empresas)
        .set({
          ...(dados.nome !== undefined && { nome: dados.nome }),
          ...(dados.documento !== undefined && { documento: dados.documento }),
          ...(dados.configuracoes && {
            configuracoes: { ...atual.configuracoes, ...dados.configuracoes },
          }),
        })
        .where(eq(empresas.id, ctx.empresaId))
        .returning();

      const antes = paraDto(atual);
      const depois = paraDto(atualizada!);
      const diff = diferencas(
        { nome: antes.nome, documento: antes.documento, ...antes.configuracoes },
        { nome: depois.nome, documento: depois.documento, ...depois.configuracoes },
      );
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'empresa',
          entidadeId: ctx.empresaId,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return depois;
    });
  }
}
