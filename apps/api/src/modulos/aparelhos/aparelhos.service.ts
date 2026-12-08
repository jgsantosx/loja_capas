import { Inject, Injectable } from '@nestjs/common';
import {
  type ApelidoModeloDto,
  type AtualizarMarcaAparelho,
  type AtualizarModelo,
  type ConectorDto,
  type CriarMarcaAparelho,
  type CriarModelo,
  type FiltroMarcasAparelho,
  type FiltroModelos,
  type MarcaAparelhoDto,
  type ModeloAparelhoDto,
  normalizarChave,
  type Pagina,
} from '@loja/shared';
import { and, asc, count, eq, isNull, like, or, type SQL, sql } from 'drizzle-orm';
import { diferencas } from '../../comum/auditoria-diff.js';
import { comecaCom, contem, visivelPara } from '../../comum/busca.js';
import type { Contexto } from '../../comum/contexto.js';
import { MENSAGENS_DUPLICIDADE } from '../../comum/duplicidade.js';
import { ErroConflito, ErroNaoEncontrado, ErroRegraNegocio } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import {
  conectores,
  marcasAparelho,
  modelosAparelho,
  modelosApelidos,
} from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';

const MSG_MARCA_DUPLICADA = MENSAGENS_DUPLICIDADE.marcas_aparelho_padrao_nome_uk;
const MSG_MODELO_DUPLICADO = MENSAGENS_DUPLICIDADE.modelos_aparelho_padrao_nome_uk;
const MSG_APELIDO_DUPLICADO = MENSAGENS_DUPLICIDADE.modelos_apelidos_padrao_uk;

function erroCatalogoPadrao(): ErroRegraNegocio {
  return new ErroRegraNegocio(
    'CATALOGO_PADRAO',
    'Itens do catálogo padrão não podem ser alterados. Cadastre um item próprio da loja.',
  );
}

/** Apelidos visíveis para a empresa, como JSON, ordenados. */
function apelidosJson(empresaId: string) {
  return sql<ApelidoModeloDto[]>`coalesce((
    select json_agg(json_build_object('id', a.id, 'apelido', a.apelido, 'padrao', a.empresa_id is null) order by a.apelido)
    from modelos_apelidos a
    where a.modelo_id = ${modelosAparelho.id} and (a.empresa_id is null or a.empresa_id = ${empresaId})
  ), '[]'::json)`;
}

@Injectable()
export class AparelhosService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly auditoria: AuditoriaService,
  ) {}

  /* ── Conectores ──────────────────────────────────────────────────────── */

  listarConectores(): Promise<ConectorDto[]> {
    return this.banco
      .select({ id: conectores.id, nome: conectores.nome })
      .from(conectores)
      .orderBy(asc(conectores.nome));
  }

  /* ── Marcas de aparelho ──────────────────────────────────────────────── */

  async listarMarcas(ctx: Contexto, filtro: FiltroMarcasAparelho): Promise<MarcaAparelhoDto[]> {
    const condicoes: SQL[] = [visivelPara(marcasAparelho.empresaId, ctx.empresaId)];
    if (filtro.busca) {
      condicoes.push(like(marcasAparelho.nomeChave, contem(normalizarChave(filtro.busca))));
    }
    if (filtro.ativo !== undefined) condicoes.push(eq(marcasAparelho.ativo, filtro.ativo));
    const linhas = await this.banco
      .select()
      .from(marcasAparelho)
      .where(and(...condicoes))
      .orderBy(asc(marcasAparelho.nome));
    return linhas.map((m) => ({
      id: m.id,
      nome: m.nome,
      ativo: m.ativo,
      padrao: m.empresaId === null,
    }));
  }

  async criarMarca(ctx: Contexto, dados: CriarMarcaAparelho): Promise<MarcaAparelhoDto> {
    return this.banco.transaction(async (tx) => {
      await this.exigirMarcaLivreNoPadrao(tx, dados.nome);
      const [marca] = await tx
        .insert(marcasAparelho)
        .values({ empresaId: ctx.empresaId, nome: dados.nome })
        .returning();
      const dto = { id: marca!.id, nome: marca!.nome, ativo: marca!.ativo, padrao: false };
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'marca_aparelho',
        entidadeId: dto.id,
        acao: 'CRIAR',
        depois: { nome: dto.nome },
      });
      return dto;
    });
  }

  async atualizarMarca(
    ctx: Contexto,
    id: string,
    dados: AtualizarMarcaAparelho,
  ): Promise<MarcaAparelhoDto> {
    return this.banco.transaction(async (tx) => {
      const [atual] = await tx
        .select()
        .from(marcasAparelho)
        .where(and(eq(marcasAparelho.id, id), visivelPara(marcasAparelho.empresaId, ctx.empresaId)))
        .for('update');
      if (!atual) throw new ErroNaoEncontrado('Marca de aparelho');
      if (atual.empresaId === null) throw erroCatalogoPadrao();
      if (dados.nome !== undefined) await this.exigirMarcaLivreNoPadrao(tx, dados.nome);

      const [nova] = await tx
        .update(marcasAparelho)
        .set(dados)
        .where(eq(marcasAparelho.id, id))
        .returning();
      const diff = diferencas(
        { nome: atual.nome, ativo: atual.ativo },
        { nome: nova!.nome, ativo: nova!.ativo },
      );
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'marca_aparelho',
          entidadeId: id,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return { id, nome: nova!.nome, ativo: nova!.ativo, padrao: false };
    });
  }

  /* ── Modelos ─────────────────────────────────────────────────────────── */

  /**
   * Busca por modelo, marca ou apelido, sem diferenciar acentos e maiúsculas:
   * - cada palavra digitada precisa aparecer no modelo, na marca ou num apelido
   *   ("samsung a15", "iphone 15 pro");
   * - ou o texto todo, sem espaços, aparece em marca+modelo ou num apelido ("iphone15promax").
   * Resultados exatos e mais curtos vêm primeiro ("iPhone 15" antes de "iPhone 15 Pro Max").
   */
  async listarModelos(ctx: Contexto, filtro: FiltroModelos): Promise<Pagina<ModeloAparelhoDto>> {
    const m = modelosAparelho;
    const ma = marcasAparelho;
    const condicoes: SQL[] = [visivelPara(m.empresaId, ctx.empresaId)];
    if (filtro.marcaAparelhoId) condicoes.push(eq(m.marcaAparelhoId, filtro.marcaAparelhoId));
    if (filtro.conectorId) condicoes.push(eq(m.conectorId, filtro.conectorId));
    if (filtro.ativo !== undefined) condicoes.push(eq(m.ativo, filtro.ativo));

    const busca = filtro.busca ? normalizarChave(filtro.busca) : '';
    const ordem: SQL[] = [];
    if (busca) {
      const apelidoVisivel = sql`(a.empresa_id is null or a.empresa_id = ${ctx.empresaId})`;
      const porPalavra = busca.split(' ').map(
        (palavra) => sql`(
          ${ma.nomeChave} like ${contem(palavra)}
          or ${m.nomeChave} like ${contem(palavra)}
          or exists (select 1 from modelos_apelidos a
                     where a.modelo_id = ${m.id} and ${apelidoVisivel}
                       and a.apelido_chave like ${contem(palavra)}))`,
      );
      const semEspacos = contem(busca.replaceAll(' ', ''));
      const juntos = sql`(
        replace(${ma.nomeChave} || ${m.nomeChave}, ' ', '') like ${semEspacos}
        or exists (select 1 from modelos_apelidos a
                   where a.modelo_id = ${m.id} and ${apelidoVisivel}
                     and replace(a.apelido_chave, ' ', '') like ${semEspacos}))`;
      condicoes.push(or(and(...porPalavra), juntos)!);
      ordem.push(
        sql`(${m.nomeChave} = ${busca}) desc`,
        sql`(${m.nomeChave} like ${comecaCom(busca)}) desc`,
        sql`length(${m.nomeChave})`,
      );
    }
    ordem.push(asc(ma.nome), sql`${m.ano} desc nulls last`, asc(m.nome));
    const onde = and(...condicoes);

    const [linhas, [contagem]] = await Promise.all([
      this.consultaModelos(this.banco, ctx.empresaId)
        .where(onde)
        .orderBy(...ordem)
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco
        .select({ total: count() })
        .from(m)
        .innerJoin(ma, eq(ma.id, m.marcaAparelhoId))
        .where(onde),
    ]);
    return {
      itens: linhas.map(paraDtoModelo),
      total: contagem!.total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  async obterModelo(
    ctx: Contexto,
    id: string,
    executor: Executor = this.banco,
  ): Promise<ModeloAparelhoDto> {
    const [linha] = await this.consultaModelos(executor, ctx.empresaId).where(
      and(eq(modelosAparelho.id, id), visivelPara(modelosAparelho.empresaId, ctx.empresaId)),
    );
    if (!linha) throw new ErroNaoEncontrado('Modelo de aparelho');
    return paraDtoModelo(linha);
  }

  async criarModelo(ctx: Contexto, dados: CriarModelo): Promise<ModeloAparelhoDto> {
    return this.banco.transaction(async (tx) => {
      const [marca] = await tx
        .select()
        .from(marcasAparelho)
        .where(
          and(
            eq(marcasAparelho.id, dados.marcaAparelhoId),
            visivelPara(marcasAparelho.empresaId, ctx.empresaId),
          ),
        );
      if (!marca) {
        throw new ErroRegraNegocio('MARCA_APARELHO_INVALIDA', 'Marca de aparelho inexistente.');
      }
      if (!marca.ativo) {
        throw new ErroRegraNegocio('MARCA_APARELHO_INATIVA', 'A marca de aparelho está inativa.');
      }
      await this.exigirConector(tx, dados.conectorId);
      await this.exigirModeloLivreNoPadrao(tx, marca.id, dados.nome);

      const [modelo] = await tx
        .insert(modelosAparelho)
        .values({
          empresaId: ctx.empresaId,
          marcaAparelhoId: marca.id,
          nome: dados.nome,
          conectorId: dados.conectorId,
          ano: dados.ano,
        })
        .returning({ id: modelosAparelho.id });

      const apelidos = unicosPorChave(dados.apelidos);
      if (apelidos.length > 0) {
        await tx.insert(modelosApelidos).values(
          apelidos.map((apelido) => ({
            modeloId: modelo!.id,
            empresaId: ctx.empresaId,
            apelido,
          })),
        );
      }
      const dto = await this.obterModelo(ctx, modelo!.id, tx);
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'modelo_aparelho',
        entidadeId: dto.id,
        acao: 'CRIAR',
        depois: camposAuditaveisModelo(dto),
      });
      return dto;
    });
  }

  async atualizarModelo(
    ctx: Contexto,
    id: string,
    dados: AtualizarModelo,
  ): Promise<ModeloAparelhoDto> {
    return this.banco.transaction(async (tx) => {
      const [atual] = await tx
        .select()
        .from(modelosAparelho)
        .where(
          and(eq(modelosAparelho.id, id), visivelPara(modelosAparelho.empresaId, ctx.empresaId)),
        )
        .for('update');
      if (!atual) throw new ErroNaoEncontrado('Modelo de aparelho');
      if (atual.empresaId === null) throw erroCatalogoPadrao();
      if (dados.conectorId !== undefined) await this.exigirConector(tx, dados.conectorId);
      if (dados.nome !== undefined) {
        await this.exigirModeloLivreNoPadrao(tx, atual.marcaAparelhoId, dados.nome);
      }

      const antes = await this.obterModelo(ctx, id, tx);
      await tx.update(modelosAparelho).set(dados).where(eq(modelosAparelho.id, id));
      const depois = await this.obterModelo(ctx, id, tx);
      const diff = diferencas(camposAuditaveisModelo(antes), camposAuditaveisModelo(depois));
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'modelo_aparelho',
          entidadeId: id,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return depois;
    });
  }

  /** A loja pode acrescentar apelidos a qualquer modelo visível, inclusive do catálogo padrão. */
  async adicionarApelido(
    ctx: Contexto,
    modeloId: string,
    apelido: string,
  ): Promise<ModeloAparelhoDto> {
    return this.banco.transaction(async (tx) => {
      await this.obterModelo(ctx, modeloId, tx);
      const [existente] = await tx
        .select({ id: modelosApelidos.id })
        .from(modelosApelidos)
        .where(
          and(
            eq(modelosApelidos.modeloId, modeloId),
            visivelPara(modelosApelidos.empresaId, ctx.empresaId),
            sql`${modelosApelidos.apelidoChave} = normalizar_texto(${apelido})`,
          ),
        );
      if (existente) throw new ErroConflito(MSG_APELIDO_DUPLICADO, 'DUPLICIDADE');

      const [novo] = await tx
        .insert(modelosApelidos)
        .values({ modeloId, empresaId: ctx.empresaId, apelido })
        .returning({ id: modelosApelidos.id });
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'apelido_modelo',
        entidadeId: novo!.id,
        acao: 'CRIAR',
        depois: { modeloId, apelido },
      });
      return this.obterModelo(ctx, modeloId, tx);
    });
  }

  async removerApelido(ctx: Contexto, modeloId: string, apelidoId: string): Promise<void> {
    await this.banco.transaction(async (tx) => {
      const [alvo] = await tx
        .select()
        .from(modelosApelidos)
        .where(
          and(
            eq(modelosApelidos.id, apelidoId),
            eq(modelosApelidos.modeloId, modeloId),
            visivelPara(modelosApelidos.empresaId, ctx.empresaId),
          ),
        );
      if (!alvo) throw new ErroNaoEncontrado('Apelido');
      if (alvo.empresaId === null) throw erroCatalogoPadrao();
      await tx.delete(modelosApelidos).where(eq(modelosApelidos.id, apelidoId));
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'apelido_modelo',
        entidadeId: apelidoId,
        acao: 'EXCLUIR',
        antes: { modeloId, apelido: alvo.apelido },
      });
    });
  }

  /* ── Auxiliares ──────────────────────────────────────────────────────── */

  private consultaModelos(executor: Executor, empresaId: string) {
    return executor
      .select({
        id: modelosAparelho.id,
        nome: modelosAparelho.nome,
        ano: modelosAparelho.ano,
        ativo: modelosAparelho.ativo,
        empresaId: modelosAparelho.empresaId,
        marcaId: marcasAparelho.id,
        marcaNome: marcasAparelho.nome,
        conectorId: conectores.id,
        conectorNome: conectores.nome,
        apelidos: apelidosJson(empresaId),
      })
      .from(modelosAparelho)
      .innerJoin(marcasAparelho, eq(marcasAparelho.id, modelosAparelho.marcaAparelhoId))
      .leftJoin(conectores, eq(conectores.id, modelosAparelho.conectorId))
      .$dynamic();
  }

  private async exigirConector(tx: Executor, conectorId: string | null): Promise<void> {
    if (conectorId === null) return;
    const [conector] = await tx
      .select({ id: conectores.id })
      .from(conectores)
      .where(eq(conectores.id, conectorId));
    if (!conector) throw new ErroRegraNegocio('CONECTOR_INVALIDO', 'Conector inexistente.');
  }

  /**
   * Os índices únicos separam catálogo padrão e itens da empresa; esta checagem impede que a
   * empresa crie um item com o mesmo nome de um item padrão.
   */
  private async exigirMarcaLivreNoPadrao(tx: Executor, nome: string): Promise<void> {
    const [existente] = await tx
      .select({ id: marcasAparelho.id })
      .from(marcasAparelho)
      .where(
        and(
          isNull(marcasAparelho.empresaId),
          sql`${marcasAparelho.nomeChave} = normalizar_texto(${nome})`,
        ),
      );
    if (existente) throw new ErroConflito(MSG_MARCA_DUPLICADA, 'DUPLICIDADE');
  }

  private async exigirModeloLivreNoPadrao(
    tx: Executor,
    marcaId: string,
    nome: string,
  ): Promise<void> {
    const [existente] = await tx
      .select({ id: modelosAparelho.id })
      .from(modelosAparelho)
      .where(
        and(
          isNull(modelosAparelho.empresaId),
          eq(modelosAparelho.marcaAparelhoId, marcaId),
          sql`${modelosAparelho.nomeChave} = normalizar_texto(${nome})`,
        ),
      );
    if (existente) throw new ErroConflito(MSG_MODELO_DUPLICADO, 'DUPLICIDADE');
  }
}

interface LinhaModelo {
  id: string;
  nome: string;
  ano: number | null;
  ativo: boolean;
  empresaId: string | null;
  marcaId: string;
  marcaNome: string;
  conectorId: string | null;
  conectorNome: string | null;
  apelidos: ApelidoModeloDto[];
}

function paraDtoModelo(l: LinhaModelo): ModeloAparelhoDto {
  return {
    id: l.id,
    nome: l.nome,
    marca: { id: l.marcaId, nome: l.marcaNome },
    conector: l.conectorId ? { id: l.conectorId, nome: l.conectorNome! } : null,
    ano: l.ano,
    ativo: l.ativo,
    padrao: l.empresaId === null,
    apelidos: l.apelidos,
  };
}

function camposAuditaveisModelo(m: ModeloAparelhoDto): Record<string, unknown> {
  return {
    nome: m.nome,
    marca: m.marca.nome,
    conector: m.conector?.nome ?? null,
    ano: m.ano,
    ativo: m.ativo,
  };
}

function unicosPorChave(textos: string[]): string[] {
  const vistos = new Set<string>();
  return textos.filter((t) => {
    const chave = normalizarChave(t);
    if (vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
}
