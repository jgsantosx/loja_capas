import { Inject, Injectable } from '@nestjs/common';
import type {
  AtualizarUsuario,
  CriarUsuario,
  FiltroUsuarios,
  Pagina,
  Papel,
  UsuarioDto,
} from '@loja/shared';
import { and, asc, eq, ilike, or, type SQL, sql } from 'drizzle-orm';
import { diferencas } from '../../comum/auditoria-diff.js';
import type { Contexto } from '../../comum/contexto.js';
import { ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import { usuarios, usuariosLojas } from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { gerarHashSenha } from '../auth/senhas.js';
import { SessoesService } from '../auth/sessoes.service.js';
import { LojasService } from '../organizacao/lojas.service.js';

/** Lojas vinculadas, em ordem estável (para comparar na auditoria). */
const lojaIdsSql = sql<string[]>`coalesce(
  (select array_agg(ul.loja_id order by ul.loja_id) from usuarios_lojas ul where ul.usuario_id = ${usuarios.id}),
  '{}'::uuid[]
)`;

const colunasDto = {
  id: usuarios.id,
  nome: usuarios.nome,
  email: usuarios.email,
  papel: usuarios.papel,
  ativo: usuarios.ativo,
  ultimoAcessoEm: usuarios.ultimoAcessoEm,
  criadoEm: usuarios.criadoEm,
  lojaIds: lojaIdsSql,
};

interface LinhaDto {
  id: string;
  nome: string;
  email: string;
  papel: Papel;
  ativo: boolean;
  ultimoAcessoEm: Date | null;
  criadoEm: Date;
  lojaIds: string[];
}

function paraDto(l: LinhaDto): UsuarioDto {
  return {
    id: l.id,
    nome: l.nome,
    email: l.email,
    papel: l.papel,
    ativo: l.ativo,
    lojaIds: l.lojaIds,
    ultimoAcessoEm: l.ultimoAcessoEm?.toISOString() ?? null,
    criadoEm: l.criadoEm.toISOString(),
  };
}

/** Escapa curingas do LIKE digitados pelo usuário. */
function padraoBusca(texto: string): string {
  return `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

@Injectable()
export class UsuariosService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly auditoria: AuditoriaService,
    private readonly lojas: LojasService,
    private readonly sessoes: SessoesService,
  ) {}

  async listar(ctx: Contexto, filtro: FiltroUsuarios): Promise<Pagina<UsuarioDto>> {
    const condicoes: SQL[] = [eq(usuarios.empresaId, ctx.empresaId)];
    if (filtro.busca) {
      const padrao = padraoBusca(filtro.busca);
      condicoes.push(or(ilike(usuarios.nome, padrao), ilike(usuarios.email, padrao))!);
    }
    if (filtro.papel) condicoes.push(eq(usuarios.papel, filtro.papel));
    if (filtro.ativo !== undefined) condicoes.push(eq(usuarios.ativo, filtro.ativo));
    const onde = and(...condicoes);

    const [linhas, total] = await Promise.all([
      this.banco
        .select(colunasDto)
        .from(usuarios)
        .where(onde)
        .orderBy(asc(usuarios.nome), asc(usuarios.id))
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco.$count(usuarios, onde),
    ]);
    return {
      itens: linhas.map(paraDto),
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  async obter(ctx: Contexto, id: string, executor: Executor = this.banco): Promise<UsuarioDto> {
    const [linha] = await executor
      .select(colunasDto)
      .from(usuarios)
      .where(and(eq(usuarios.id, id), eq(usuarios.empresaId, ctx.empresaId)));
    if (!linha) throw new ErroNaoEncontrado('Usuário');
    return paraDto(linha);
  }

  async criar(ctx: Contexto, dados: CriarUsuario): Promise<UsuarioDto> {
    const lojaIds = dados.papel === 'ADMIN' ? [] : [...new Set(dados.lojaIds)];
    this.exigirLojaParaNaoAdmin(dados.papel, lojaIds);
    const senhaHash = await gerarHashSenha(dados.senha);

    return this.banco.transaction(async (tx) => {
      await this.lojas.validarIds(tx, ctx.empresaId, lojaIds);
      const [criado] = await tx
        .insert(usuarios)
        .values({
          empresaId: ctx.empresaId,
          nome: dados.nome,
          email: dados.email,
          senhaHash,
          papel: dados.papel,
        })
        .returning({ id: usuarios.id });
      if (lojaIds.length > 0) {
        await tx
          .insert(usuariosLojas)
          .values(lojaIds.map((lojaId) => ({ usuarioId: criado!.id, lojaId })));
      }
      const dto = await this.obter(ctx, criado!.id, tx);
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'usuario',
        entidadeId: dto.id,
        acao: 'CRIAR',
        depois: { nome: dto.nome, email: dto.email, papel: dto.papel, lojaIds: dto.lojaIds },
      });
      return dto;
    });
  }

  async atualizar(ctx: Contexto, id: string, dados: AtualizarUsuario): Promise<UsuarioDto> {
    const proprio = id === ctx.usuarioId;
    if (proprio && dados.ativo === false) {
      throw new ErroRegraNegocio('AUTO_INATIVACAO', 'Você não pode inativar o próprio usuário.');
    }
    if (proprio && dados.papel !== undefined && dados.papel !== ctx.papel) {
      throw new ErroRegraNegocio('AUTO_REBAIXAMENTO', 'Você não pode alterar o próprio perfil.');
    }

    return this.banco.transaction(async (tx) => {
      const antes = await this.travarEObter(tx, ctx, id, dados);

      const papelFinal = dados.papel ?? antes.papel;
      const ativoFinal = dados.ativo ?? antes.ativo;
      const perdeAdmin =
        antes.papel === 'ADMIN' && antes.ativo && (papelFinal !== 'ADMIN' || !ativoFinal);
      if (perdeAdmin) await this.exigirOutroAdmin(tx, ctx.empresaId, id);

      let lojaIdsFinal = dados.lojaIds ? [...new Set(dados.lojaIds)].sort() : antes.lojaIds;
      if (papelFinal === 'ADMIN') lojaIdsFinal = [];
      this.exigirLojaParaNaoAdmin(papelFinal, lojaIdsFinal);

      const { lojaIds: _ignorado, ...campos } = dados;
      if (Object.keys(campos).length > 0) {
        await tx.update(usuarios).set(campos).where(eq(usuarios.id, id));
      }
      if (lojaIdsFinal.join() !== antes.lojaIds.join()) {
        await this.lojas.validarIds(tx, ctx.empresaId, lojaIdsFinal);
        await tx.delete(usuariosLojas).where(eq(usuariosLojas.usuarioId, id));
        if (lojaIdsFinal.length > 0) {
          await tx
            .insert(usuariosLojas)
            .values(lojaIdsFinal.map((lojaId) => ({ usuarioId: id, lojaId })));
        }
      }
      // Usuário inativado perde o acesso na hora (regra A5).
      if (antes.ativo && !ativoFinal) await this.sessoes.encerrarDoUsuario(tx, id);

      const depois = await this.obter(ctx, id, tx);
      const diff = diferencas(this.camposAuditaveis(antes), this.camposAuditaveis(depois));
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'usuario',
          entidadeId: id,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return depois;
    });
  }

  /** Senha definida pelo administrador; encerra todas as sessões do usuário (regra A5). */
  async redefinirSenha(ctx: Contexto, id: string, novaSenha: string): Promise<void> {
    const senhaHash = await gerarHashSenha(novaSenha);
    await this.banco.transaction(async (tx) => {
      const atualizados = await tx
        .update(usuarios)
        .set({ senhaHash })
        .where(and(eq(usuarios.id, id), eq(usuarios.empresaId, ctx.empresaId)))
        .returning({ id: usuarios.id });
      if (atualizados.length === 0) throw new ErroNaoEncontrado('Usuário');
      await this.sessoes.encerrarDoUsuario(tx, id);
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'usuario',
        entidadeId: id,
        acao: 'REDEFINIR_SENHA',
      });
    });
  }

  /**
   * Trava a linha do usuário. Se a alteração pode tirar um administrador de cena, trava todos
   * os administradores da empresa (em ordem fixa, evitando deadlock) para a checagem da A6.
   */
  private async travarEObter(
    tx: Executor,
    ctx: Contexto,
    id: string,
    dados: AtualizarUsuario,
  ): Promise<UsuarioDto> {
    const podeAfetarAdmins = dados.papel !== undefined || dados.ativo === false;
    await tx
      .select({ id: usuarios.id })
      .from(usuarios)
      .where(
        podeAfetarAdmins
          ? and(
              eq(usuarios.empresaId, ctx.empresaId),
              or(eq(usuarios.papel, 'ADMIN'), eq(usuarios.id, id)),
            )
          : and(eq(usuarios.empresaId, ctx.empresaId), eq(usuarios.id, id)),
      )
      .orderBy(asc(usuarios.id))
      .for('update');
    return this.obter(ctx, id, tx);
  }

  private async exigirOutroAdmin(tx: Executor, empresaId: string, exceto: string): Promise<void> {
    const outros = await tx.$count(
      usuarios,
      and(
        eq(usuarios.empresaId, empresaId),
        eq(usuarios.papel, 'ADMIN'),
        eq(usuarios.ativo, true),
        sql`${usuarios.id} <> ${exceto}`,
      ),
    );
    if (outros === 0) {
      throw new ErroRegraNegocio(
        'ULTIMO_ADMIN',
        'A empresa precisa de pelo menos um administrador ativo.',
      );
    }
  }

  private exigirLojaParaNaoAdmin(papel: Papel, lojaIds: string[]): void {
    if (papel !== 'ADMIN' && lojaIds.length === 0) {
      throw new ErroRegraNegocio(
        'USUARIO_SEM_LOJA',
        'Gerentes e vendedores precisam estar vinculados a pelo menos uma loja.',
      );
    }
  }

  private camposAuditaveis(u: UsuarioDto): Record<string, unknown> {
    return { nome: u.nome, email: u.email, papel: u.papel, ativo: u.ativo, lojaIds: u.lojaIds };
  }
}
