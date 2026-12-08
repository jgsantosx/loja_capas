import { Inject, Injectable } from '@nestjs/common';
import {
  type AtualizarCor,
  type CorDto,
  type FiltroLista,
  type ItemListaDto,
  normalizarChave,
} from '@loja/shared';
import { and, asc, eq, like, type SQL } from 'drizzle-orm';
import { diferencas } from '../../comum/auditoria-diff.js';
import { contem } from '../../comum/busca.js';
import type { Contexto } from '../../comum/contexto.js';
import { ErroNaoEncontrado } from '../../comum/erros.js';
import { BANCO, type Banco } from '../../db/banco.js';
import { cores, marcas, materiais } from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';

/**
 * Listas simples por empresa (marcas de acessório, cores, materiais): mesmo comportamento,
 * tabelas diferentes. Cores têm, além do nome, um `hex` opcional.
 *
 * As três tabelas têm as mesmas colunas (cores, mais `hex`); por isso a tabela é tratada
 * pelo tipo de `marcas` e o `hex` é lido/gravado só quando `comHex` está ligado.
 */
type TabelaLista = typeof marcas;

interface ConfigLista {
  tabela: TabelaLista;
  entidade: string;
  rotulo: string;
  comHex: boolean;
}

type DadosItem = { nome?: string; ativo?: boolean; hex?: string | null };

abstract class ServicoLista {
  protected constructor(
    private readonly banco: Banco,
    private readonly auditoria: AuditoriaService,
    private readonly cfg: ConfigLista,
  ) {}

  async listar(ctx: Contexto, filtro: FiltroLista): Promise<ItemListaDto[]> {
    const t = this.cfg.tabela;
    const condicoes: SQL[] = [eq(t.empresaId, ctx.empresaId)];
    if (filtro.busca) condicoes.push(like(t.nomeChave, contem(normalizarChave(filtro.busca))));
    if (filtro.ativo !== undefined) condicoes.push(eq(t.ativo, filtro.ativo));
    const linhas = await this.banco
      .select()
      .from(t)
      .where(and(...condicoes))
      .orderBy(asc(t.nome));
    return linhas.map((l) => this.paraDto(l));
  }

  async criar(ctx: Contexto, dados: DadosItem & { nome: string }): Promise<ItemListaDto> {
    return this.banco.transaction(async (tx) => {
      const valores: Record<string, unknown> = { empresaId: ctx.empresaId, nome: dados.nome };
      if (this.cfg.comHex) valores.hex = dados.hex ?? null;
      const [linha] = await tx
        .insert(this.cfg.tabela)
        .values(valores as TabelaLista['$inferInsert'])
        .returning();
      const dto = this.paraDto(linha!);
      await this.auditoria.registrar(tx, ctx, {
        entidade: this.cfg.entidade,
        entidadeId: dto.id,
        acao: 'CRIAR',
        depois: { ...dto },
      });
      return dto;
    });
  }

  async atualizar(ctx: Contexto, id: string, dados: DadosItem): Promise<ItemListaDto> {
    const t = this.cfg.tabela;
    return this.banco.transaction(async (tx) => {
      const [atual] = await tx
        .select()
        .from(t)
        .where(and(eq(t.id, id), eq(t.empresaId, ctx.empresaId)))
        .for('update');
      if (!atual) throw new ErroNaoEncontrado(this.cfg.rotulo);

      const valores: Record<string, unknown> = {};
      if (dados.nome !== undefined) valores.nome = dados.nome;
      if (dados.ativo !== undefined) valores.ativo = dados.ativo;
      if (this.cfg.comHex && dados.hex !== undefined) valores.hex = dados.hex;
      const [nova] =
        Object.keys(valores).length > 0
          ? await tx
              .update(t)
              .set(valores as Partial<TabelaLista['$inferInsert']>)
              .where(eq(t.id, id))
              .returning()
          : [atual];

      const antes = this.paraDto(atual);
      const depois = this.paraDto(nova!);
      const diff = diferencas({ ...antes }, { ...depois });
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: this.cfg.entidade,
          entidadeId: id,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return depois;
    });
  }

  private paraDto(linha: TabelaLista['$inferSelect']): ItemListaDto | CorDto {
    const base = { id: linha.id, nome: linha.nome, ativo: linha.ativo };
    if (!this.cfg.comHex) return base;
    return { ...base, hex: (linha as { hex?: string | null }).hex ?? null };
  }
}

@Injectable()
export class MarcasService extends ServicoLista {
  constructor(@Inject(BANCO) banco: Banco, auditoria: AuditoriaService) {
    super(banco, auditoria, { tabela: marcas, entidade: 'marca', rotulo: 'Marca', comHex: false });
  }
}

@Injectable()
export class CoresService extends ServicoLista {
  constructor(@Inject(BANCO) banco: Banco, auditoria: AuditoriaService) {
    super(banco, auditoria, {
      tabela: cores as unknown as TabelaLista,
      entidade: 'cor',
      rotulo: 'Cor',
      comHex: true,
    });
  }

  override atualizar(ctx: Contexto, id: string, dados: AtualizarCor): Promise<CorDto> {
    return super.atualizar(ctx, id, dados) as Promise<CorDto>;
  }
}

@Injectable()
export class MateriaisService extends ServicoLista {
  constructor(@Inject(BANCO) banco: Banco, auditoria: AuditoriaService) {
    super(banco, auditoria, {
      tabela: materiais as unknown as TabelaLista,
      entidade: 'material',
      rotulo: 'Material',
      comHex: false,
    });
  }
}
