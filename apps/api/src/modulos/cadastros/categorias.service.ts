import { Inject, Injectable } from '@nestjs/common';
import type {
  AtualizarCategoria,
  CategoriaDto,
  CriarCategoria,
  CriarTipo,
  FiltroCategorias,
  TipoDto,
} from '@loja/shared';
import { and, asc, eq, or } from 'drizzle-orm';
import { diferencas } from '../../comum/auditoria-diff.js';
import type { Contexto } from '../../comum/contexto.js';
import { ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import { categorias } from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';

type LinhaCategoria = typeof categorias.$inferSelect;

function paraTipo(t: LinhaCategoria): TipoDto {
  return { id: t.id, nome: t.nome, ativo: t.ativo };
}

function camposAuditaveis(c: LinhaCategoria): Record<string, unknown> {
  return c.categoriaPaiId
    ? { nome: c.nome, ativo: c.ativo }
    : {
        nome: c.nome,
        ativo: c.ativo,
        exigeCompatibilidade: c.exigeCompatibilidade,
        usaCor: c.usaCor,
      };
}

@Injectable()
export class CategoriasService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly auditoria: AuditoriaService,
  ) {}

  /**
   * Árvore categoria → tipos.
   * - `ativo=true`: categorias ativas, só com os tipos ativos (o que aparece para cadastrar produto);
   * - `ativo=false`: o que está inativo — categorias inativas (com todos os tipos) e categorias
   *   ativas que tenham tipos inativos (só com esses tipos), para poder reativar.
   */
  async arvore(ctx: Contexto, filtro: FiltroCategorias): Promise<CategoriaDto[]> {
    const linhas = await this.banco
      .select()
      .from(categorias)
      .where(eq(categorias.empresaId, ctx.empresaId))
      .orderBy(asc(categorias.nome));
    const arvore = montarArvore(linhas);
    if (filtro.ativo === true) {
      return arvore
        .filter((c) => c.ativo)
        .map((c) => ({ ...c, tipos: c.tipos.filter((t) => t.ativo) }));
    }
    if (filtro.ativo === false) {
      return arvore
        .filter((c) => !c.ativo || c.tipos.some((t) => !t.ativo))
        .map((c) => (c.ativo ? { ...c, tipos: c.tipos.filter((t) => !t.ativo) } : c));
    }
    return arvore;
  }

  async criar(ctx: Contexto, dados: CriarCategoria): Promise<CategoriaDto> {
    return this.banco.transaction(async (tx) => {
      const [criada] = await tx
        .insert(categorias)
        .values({ empresaId: ctx.empresaId, ...dados })
        .returning();
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'categoria',
        entidadeId: criada!.id,
        acao: 'CRIAR',
        depois: camposAuditaveis(criada!),
      });
      return this.obter(tx, ctx, criada!.id);
    });
  }

  async criarTipo(ctx: Contexto, categoriaId: string, dados: CriarTipo): Promise<CategoriaDto> {
    return this.banco.transaction(async (tx) => {
      const pai = await this.linha(tx, ctx, categoriaId);
      if (pai.categoriaPaiId !== null) {
        throw new ErroRegraNegocio(
          'NIVEL_MAXIMO',
          'Tipos não têm subtipos: o cadastro tem dois níveis (categoria → tipo).',
        );
      }
      const [tipo] = await tx
        .insert(categorias)
        .values({ empresaId: ctx.empresaId, categoriaPaiId: pai.id, nome: dados.nome })
        .returning();
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'categoria',
        entidadeId: tipo!.id,
        acao: 'CRIAR',
        depois: { ...camposAuditaveis(tipo!), categoria: pai.nome },
      });
      return this.obter(tx, ctx, pai.id);
    });
  }

  /** Altera categoria ou tipo; devolve sempre a categoria completa (com os tipos). */
  async atualizar(ctx: Contexto, id: string, dados: AtualizarCategoria): Promise<CategoriaDto> {
    return this.banco.transaction(async (tx) => {
      const atual = await this.linha(tx, ctx, id, true);
      const ehTipo = atual.categoriaPaiId !== null;
      if (ehTipo && (dados.exigeCompatibilidade !== undefined || dados.usaCor !== undefined)) {
        throw new ErroRegraNegocio(
          'CONFIGURACAO_NA_CATEGORIA',
          'Compatibilidade e cor são definidas na categoria e valem para todos os seus tipos.',
        );
      }
      const [nova] = await tx
        .update(categorias)
        .set(dados)
        .where(eq(categorias.id, id))
        .returning();
      const diff = diferencas(camposAuditaveis(atual), camposAuditaveis(nova!));
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'categoria',
          entidadeId: id,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return this.obter(tx, ctx, atual.categoriaPaiId ?? id);
    });
  }

  private async linha(
    tx: Executor,
    ctx: Contexto,
    id: string,
    travar = false,
  ): Promise<LinhaCategoria> {
    const consulta = tx
      .select()
      .from(categorias)
      .where(and(eq(categorias.id, id), eq(categorias.empresaId, ctx.empresaId)));
    const [linha] = travar ? await consulta.for('update') : await consulta;
    if (!linha) throw new ErroNaoEncontrado('Categoria');
    return linha;
  }

  private async obter(tx: Executor, ctx: Contexto, raizId: string): Promise<CategoriaDto> {
    const linhas = await tx
      .select()
      .from(categorias)
      .where(
        and(
          eq(categorias.empresaId, ctx.empresaId),
          or(eq(categorias.id, raizId), eq(categorias.categoriaPaiId, raizId)),
        ),
      )
      .orderBy(asc(categorias.nome));
    const [categoria] = montarArvore(linhas);
    if (!categoria) throw new ErroNaoEncontrado('Categoria');
    return categoria;
  }
}

function montarArvore(linhas: LinhaCategoria[]): CategoriaDto[] {
  const raizes = linhas.filter((l) => l.categoriaPaiId === null);
  return raizes.map((r) => ({
    id: r.id,
    nome: r.nome,
    ativo: r.ativo,
    exigeCompatibilidade: r.exigeCompatibilidade,
    usaCor: r.usaCor,
    tipos: linhas.filter((l) => l.categoriaPaiId === r.id).map(paraTipo),
  }));
}
