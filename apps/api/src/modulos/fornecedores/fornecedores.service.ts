import { Inject, Injectable } from '@nestjs/common';
import {
  type AtualizarFornecedor,
  type CriarFornecedor,
  type FiltroFornecedores,
  type FornecedorDto,
  normalizarChave,
  normalizarDocumento,
  type Pagina,
  type Uf,
} from '@loja/shared';
import { and, asc, eq, like, or, type SQL, sql } from 'drizzle-orm';
import { diferencas } from '../../comum/auditoria-diff.js';
import { contem } from '../../comum/busca.js';
import type { Contexto } from '../../comum/contexto.js';
import { ErroNaoEncontrado } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import { fornecedores } from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';

type LinhaFornecedor = typeof fornecedores.$inferSelect;

function paraDto(f: LinhaFornecedor): FornecedorDto {
  return {
    id: f.id,
    razaoSocial: f.razaoSocial,
    nomeFantasia: f.nomeFantasia,
    tipoDocumento: f.documento ? (f.documento.length === 11 ? 'CPF' : 'CNPJ') : null,
    documento: f.documento,
    telefone: f.telefone,
    whatsapp: f.whatsapp,
    email: f.email,
    cep: f.cep,
    logradouro: f.logradouro,
    numero: f.numero,
    complemento: f.complemento,
    bairro: f.bairro,
    cidade: f.cidade,
    uf: f.uf as Uf | null,
    observacoes: f.observacoes,
    ativo: f.ativo,
    criadoEm: f.criadoEm.toISOString(),
  };
}

function camposAuditaveis(f: FornecedorDto): Record<string, unknown> {
  const { id: _id, criadoEm: _criadoEm, tipoDocumento: _tipo, ...campos } = f;
  return campos;
}

@Injectable()
export class FornecedoresService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Busca por razão social, nome fantasia ou cidade (sem acento) e por CPF/CNPJ. */
  async listar(ctx: Contexto, filtro: FiltroFornecedores): Promise<Pagina<FornecedorDto>> {
    const f = fornecedores;
    const condicoes: SQL[] = [eq(f.empresaId, ctx.empresaId)];
    if (filtro.ativo !== undefined) condicoes.push(eq(f.ativo, filtro.ativo));
    if (filtro.busca) {
      const texto = contem(normalizarChave(filtro.busca));
      const alternativas: SQL[] = [
        sql`normalizar_texto(${f.razaoSocial}) like ${texto}`,
        sql`normalizar_texto(coalesce(${f.nomeFantasia}, '')) like ${texto}`,
        sql`normalizar_texto(coalesce(${f.cidade}, '')) like ${texto}`,
      ];
      const documento = normalizarDocumento(filtro.busca);
      if (/^[0-9A-Z]{3,}$/.test(documento)) alternativas.push(like(f.documento, contem(documento)));
      condicoes.push(or(...alternativas)!);
    }
    const onde = and(...condicoes);

    const [linhas, total] = await Promise.all([
      this.banco
        .select()
        .from(f)
        .where(onde)
        .orderBy(asc(f.razaoSocial), asc(f.id))
        .limit(filtro.porPagina)
        .offset((filtro.pagina - 1) * filtro.porPagina),
      this.banco.$count(f, onde),
    ]);
    return {
      itens: linhas.map(paraDto),
      total,
      pagina: filtro.pagina,
      porPagina: filtro.porPagina,
    };
  }

  async obter(ctx: Contexto, id: string, executor: Executor = this.banco): Promise<FornecedorDto> {
    return paraDto(await this.linha(executor, ctx, id));
  }

  async criar(ctx: Contexto, dados: CriarFornecedor): Promise<FornecedorDto> {
    return this.banco.transaction(async (tx) => {
      const [criado] = await tx
        .insert(fornecedores)
        .values({ ...dados, empresaId: ctx.empresaId })
        .returning();
      const dto = paraDto(criado!);
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'fornecedor',
        entidadeId: dto.id,
        acao: 'CRIAR',
        depois: camposAuditaveis(dto),
      });
      return dto;
    });
  }

  async atualizar(ctx: Contexto, id: string, dados: AtualizarFornecedor): Promise<FornecedorDto> {
    return this.banco.transaction(async (tx) => {
      const antes = paraDto(await this.linha(tx, ctx, id, true));
      const [novo] =
        Object.keys(dados).length > 0
          ? await tx.update(fornecedores).set(dados).where(eq(fornecedores.id, id)).returning()
          : [await this.linha(tx, ctx, id)];
      const depois = paraDto(novo!);
      const diff = diferencas(camposAuditaveis(antes), camposAuditaveis(depois));
      if (diff) {
        await this.auditoria.registrar(tx, ctx, {
          entidade: 'fornecedor',
          entidadeId: id,
          acao: 'ATUALIZAR',
          ...diff,
        });
      }
      return depois;
    });
  }

  private async linha(
    executor: Executor,
    ctx: Contexto,
    id: string,
    travar = false,
  ): Promise<LinhaFornecedor> {
    const consulta = executor
      .select()
      .from(fornecedores)
      .where(and(eq(fornecedores.id, id), eq(fornecedores.empresaId, ctx.empresaId)));
    const [linha] = travar ? await consulta.for('update') : await consulta;
    if (!linha) throw new ErroNaoEncontrado('Fornecedor');
    return linha;
  }
}
