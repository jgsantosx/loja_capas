import { Inject, Injectable } from '@nestjs/common';
import { type Login, permissoesDoPapel, type SessaoDto, type TrocarSenha } from '@loja/shared';
import { eq } from 'drizzle-orm';
import type { Contexto } from '../../comum/contexto.js';
import { ErroNaoAutenticado, ErroRegraNegocio, ErroSemPermissao } from '../../comum/erros.js';
import { BANCO, type Banco, type Executor } from '../../db/banco.js';
import { empresas, usuarios } from '../../db/schema/index.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { LojasService } from '../organizacao/lojas.service.js';
import { conferirSenha, gerarHashSenha, hashFicticio } from './senhas.js';
import { SessoesService } from './sessoes.service.js';

const MENSAGEM_LOGIN_INVALIDO = 'E-mail ou senha inválidos.';

export interface Requisitante {
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(BANCO) private readonly banco: Banco,
    private readonly sessoes: SessoesService,
    private readonly lojas: LojasService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async login(dados: Login, origem: Requisitante): Promise<{ token: string; sessao: SessaoDto }> {
    const [usuario] = await this.banco
      .select({
        id: usuarios.id,
        empresaId: usuarios.empresaId,
        senhaHash: usuarios.senhaHash,
        papel: usuarios.papel,
        ativo: usuarios.ativo,
        empresaAtiva: empresas.ativo,
      })
      .from(usuarios)
      .innerJoin(empresas, eq(empresas.id, usuarios.empresaId))
      .where(eq(usuarios.email, dados.email));

    // Sempre verifica uma senha, exista ou não o usuário, para não vazar e-mails pelo tempo (A3).
    const senhaOk = await conferirSenha(usuario?.senhaHash ?? (await hashFicticio()), dados.senha);

    if (!usuario || !senhaOk || !usuario.ativo || !usuario.empresaAtiva) {
      if (usuario) {
        await this.auditoria.registrar(
          this.banco,
          { empresaId: usuario.empresaId, usuarioId: usuario.id, ip: origem.ip },
          {
            entidade: 'usuario',
            entidadeId: usuario.id,
            acao: 'LOGIN_FALHOU',
            depois: { motivo: !senhaOk ? 'senha incorreta' : 'usuário ou empresa inativo' },
          },
        );
      }
      throw new ErroNaoAutenticado(MENSAGEM_LOGIN_INVALIDO);
    }

    return this.banco.transaction(async (tx) => {
      const acessiveis = await this.lojas.acessiveis(tx, usuario);
      // Seleciona a loja automaticamente só quando não há dúvida (uma única loja).
      const lojaId = acessiveis.length === 1 ? acessiveis[0]!.id : null;

      await this.sessoes.limparExpiradas(tx);
      const { token, sessaoId } = await this.sessoes.criar(tx, {
        usuarioId: usuario.id,
        lojaId,
        ...origem,
      });
      await tx
        .update(usuarios)
        .set({ ultimoAcessoEm: new Date() })
        .where(eq(usuarios.id, usuario.id));
      await this.auditoria.registrar(
        tx,
        { empresaId: usuario.empresaId, usuarioId: usuario.id, ip: origem.ip },
        { entidade: 'usuario', entidadeId: usuario.id, acao: 'LOGIN' },
      );

      const sessao = await this.montarSessao(tx, {
        usuarioId: usuario.id,
        empresaId: usuario.empresaId,
        lojaId,
        sessaoId,
      });
      return { token, sessao };
    });
  }

  sessaoAtual(ctx: Contexto): Promise<SessaoDto> {
    return this.montarSessao(this.banco, ctx);
  }

  async selecionarLoja(ctx: Contexto, lojaId: string): Promise<SessaoDto> {
    const acessiveis = await this.lojas.acessiveis(this.banco, {
      id: ctx.usuarioId,
      empresaId: ctx.empresaId,
      papel: ctx.papel,
    });
    if (!acessiveis.some((l) => l.id === lojaId)) {
      throw new ErroSemPermissao('Você não tem acesso a esta loja.');
    }
    await this.sessoes.definirLoja(ctx.sessaoId, lojaId);
    return this.montarSessao(this.banco, { ...ctx, lojaId });
  }

  async logout(ctx: Contexto): Promise<void> {
    await this.banco.transaction(async (tx) => {
      await this.sessoes.encerrar(tx, ctx.sessaoId);
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'usuario',
        entidadeId: ctx.usuarioId,
        acao: 'LOGOUT',
      });
    });
  }

  /** Troca a própria senha e encerra as outras sessões do usuário (regra A5). */
  async trocarSenha(ctx: Contexto, dados: TrocarSenha): Promise<void> {
    const [usuario] = await this.banco
      .select({ senhaHash: usuarios.senhaHash })
      .from(usuarios)
      .where(eq(usuarios.id, ctx.usuarioId));
    if (!usuario || !(await conferirSenha(usuario.senhaHash, dados.senhaAtual))) {
      throw new ErroRegraNegocio('SENHA_ATUAL_INCORRETA', 'A senha atual está incorreta.');
    }
    if (dados.senhaAtual === dados.novaSenha) {
      throw new ErroRegraNegocio('SENHA_REPETIDA', 'A nova senha deve ser diferente da atual.');
    }
    const novoHash = await gerarHashSenha(dados.novaSenha);
    await this.banco.transaction(async (tx) => {
      await tx.update(usuarios).set({ senhaHash: novoHash }).where(eq(usuarios.id, ctx.usuarioId));
      await this.sessoes.encerrarDoUsuario(tx, ctx.usuarioId, ctx.sessaoId);
      await this.auditoria.registrar(tx, ctx, {
        entidade: 'usuario',
        entidadeId: ctx.usuarioId,
        acao: 'TROCAR_SENHA',
      });
    });
  }

  private async montarSessao(
    executor: Executor,
    ids: { usuarioId: string; empresaId: string; lojaId: string | null; sessaoId: string },
  ): Promise<SessaoDto> {
    const [linha] = await executor
      .select({
        id: usuarios.id,
        nome: usuarios.nome,
        email: usuarios.email,
        papel: usuarios.papel,
        empresaId: empresas.id,
        empresaNome: empresas.nome,
      })
      .from(usuarios)
      .innerJoin(empresas, eq(empresas.id, usuarios.empresaId))
      .where(eq(usuarios.id, ids.usuarioId));
    if (!linha) throw new ErroNaoAutenticado();

    const acessiveis = await this.lojas.acessiveis(executor, {
      id: linha.id,
      empresaId: linha.empresaId,
      papel: linha.papel,
    });
    const resumo = acessiveis.map((l) => ({ id: l.id, nome: l.nome, codigo: l.codigo }));
    return {
      usuario: { id: linha.id, nome: linha.nome, email: linha.email, papel: linha.papel },
      empresa: { id: linha.empresaId, nome: linha.empresaNome },
      lojaAtiva: resumo.find((l) => l.id === ids.lojaId) ?? null,
      lojas: resumo,
      permissoes: permissoesDoPapel(linha.papel),
    };
  }
}
