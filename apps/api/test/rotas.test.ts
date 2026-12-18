import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerGuard } from '@nestjs/throttler';
import { MATRIZ_PERMISSOES, type Papel, type Permissao } from '@loja/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CHAVE_PERMISSOES, CHAVE_PUBLICO } from '../src/comum/contexto.js';
import { carregarEnv } from '../src/config/env.js';
import { criarApp, PREFIXO_API } from '../src/criar-app.js';

/**
 * Inventário de rotas × permissões (regra A1 e docs/arquitetura.md §6).
 *
 * Percorre todas as rotas registradas na aplicação e compara o que a GuardaAcesso vai exigir
 * (@Publico, @RequerPermissao no método e na classe) com a tabela abaixo. Uma rota nova, removida
 * ou com a permissão trocada faz o teste falhar: quem cria a rota decide a permissão e atualiza a
 * tabela. Rotas só com sessão (sem permissão) ficam numa lista explícita.
 */

/** §6: quem tem cada permissão. */
const MATRIZ_SECAO_6: Record<Permissao, Papel[]> = {
  'usuarios.gerenciar': ['ADMIN'],
  'lojas.gerenciar': ['ADMIN'],
  'empresa.configurar': ['ADMIN'],
  'auditoria.consultar': ['ADMIN', 'GERENTE'],
  'cadastros.gerenciar': ['ADMIN', 'GERENTE'],
  'catalogo.consultar': ['ADMIN', 'GERENTE', 'VENDEDOR'],
  'estoque.consultar': ['ADMIN', 'GERENTE', 'VENDEDOR'],
  'estoque.movimentar': ['ADMIN', 'GERENTE'],
  'estoque.autorizar_negativo': ['ADMIN', 'GERENTE'],
  'vendas.registrar': ['ADMIN', 'GERENTE', 'VENDEDOR'],
  'vendas.cancelar': ['ADMIN', 'GERENTE'],
  'vendas.reembolsar': ['ADMIN', 'GERENTE'],
  'vendas.desconto_sem_limite': ['ADMIN', 'GERENTE'],
  'relatorios.consultar': ['ADMIN', 'GERENTE'],
  'etiquetas.imprimir': ['ADMIN', 'GERENTE', 'VENDEDOR'],
};

/** Sem login (A1): só estas. */
const PUBLICA = 'PUBLICA';
/** Basta estar logado: sessão, troca de senha e o que a tela precisa para escolher a loja. */
const SESSAO = 'SESSAO';
type Acesso = typeof PUBLICA | typeof SESSAO | Permissao[];

const CATALOGO: Permissao[] = ['catalogo.consultar'];
const CADASTROS: Permissao[] = ['cadastros.gerenciar'];
const CONSULTA_ESTOQUE: Permissao[] = ['estoque.consultar'];
const MOVIMENTA_ESTOQUE: Permissao[] = ['estoque.movimentar'];
const VENDAS: Permissao[] = ['vendas.registrar'];
const ETIQUETAS: Permissao[] = ['etiquetas.imprimir'];
const RELATORIOS: Permissao[] = ['relatorios.consultar'];
const USUARIOS: Permissao[] = ['usuarios.gerenciar'];

/** Rota (relativa a /api/v1) → acesso esperado. Tirado do §6 e das rotas de cada fase (§10). */
const ESPERADO: Record<string, Acesso> = {
  // Fase 0 — acesso, empresa, lojas, usuários, auditoria
  'GET saude': PUBLICA,
  'POST auth/login': PUBLICA,
  'POST auth/logout': SESSAO,
  'GET auth/sessao': SESSAO,
  'PUT auth/sessao/loja': SESSAO,
  'PUT auth/senha': SESSAO,
  'GET empresa': SESSAO,
  'PATCH empresa': ['empresa.configurar'],
  'GET lojas': SESSAO,
  'POST lojas': ['lojas.gerenciar'],
  'PATCH lojas/:id': ['lojas.gerenciar'],
  'GET usuarios': USUARIOS,
  'GET usuarios/:id': USUARIOS,
  'POST usuarios': USUARIOS,
  'PATCH usuarios/:id': USUARIOS,
  'POST usuarios/:id/redefinir-senha': USUARIOS,
  'GET auditoria': ['auditoria.consultar'],

  // Fase 1 — consultas para todos; alterações e fornecedores para gerente e administrador
  'GET aparelhos/conectores': CATALOGO,
  'GET aparelhos/marcas': CATALOGO,
  'POST aparelhos/marcas': CADASTROS,
  'PATCH aparelhos/marcas/:id': CADASTROS,
  'GET aparelhos/modelos': CATALOGO,
  'GET aparelhos/modelos/:id': CATALOGO,
  'POST aparelhos/modelos': CADASTROS,
  'PATCH aparelhos/modelos/:id': CADASTROS,
  'POST aparelhos/modelos/:id/apelidos': CADASTROS,
  'DELETE aparelhos/modelos/:id/apelidos/:apelidoId': CADASTROS,
  'GET categorias': CATALOGO,
  'POST categorias': CADASTROS,
  'POST categorias/:id/tipos': CADASTROS,
  'PATCH categorias/:id': CADASTROS,
  'GET marcas': CATALOGO,
  'POST marcas': CADASTROS,
  'PATCH marcas/:id': CADASTROS,
  'GET cores': CATALOGO,
  'POST cores': CADASTROS,
  'PATCH cores/:id': CADASTROS,
  'GET materiais': CATALOGO,
  'POST materiais': CADASTROS,
  'PATCH materiais/:id': CADASTROS,
  'GET fornecedores': CADASTROS,
  'GET fornecedores/:id': CADASTROS,
  'POST fornecedores': CADASTROS,
  'PATCH fornecedores/:id': CADASTROS,

  // Fase 2 — produtos e variações
  'GET produtos': CATALOGO,
  'GET produtos/:id': CATALOGO,
  'POST produtos': CADASTROS,
  'PATCH produtos/:id': CADASTROS,
  'POST produtos/:id/variacoes': CADASTROS,
  'GET variacoes': CATALOGO,
  'GET variacoes/:id': CATALOGO,
  'PATCH variacoes/:id': CADASTROS,
  'POST variacoes/:id/codigo-interno': CADASTROS,

  // Fase 3 — estoque. O vendedor consulta (sem custo); só gerente e administrador movimentam.
  'GET estoque/conferencia': MOVIMENTA_ESTOQUE,
  'GET estoque/variacoes/:id': CONSULTA_ESTOQUE,
  'PATCH estoque/variacoes/:id': MOVIMENTA_ESTOQUE,
  'GET estoque/variacoes/:id/movimentacoes': CONSULTA_ESTOQUE,
  // A entrada continua aberta ao vendedor (atalho "Imprimir etiquetas"), sem custo (T012).
  'GET entradas': CONSULTA_ESTOQUE,
  'GET entradas/:id': CONSULTA_ESTOQUE,
  'POST entradas': MOVIMENTA_ESTOQUE,
  'POST entradas/:id/cancelar': MOVIMENTA_ESTOQUE,
  'GET saidas': CONSULTA_ESTOQUE,
  'GET saidas/:id': CONSULTA_ESTOQUE,
  'POST saidas': MOVIMENTA_ESTOQUE,
  'POST saidas/:id/cancelar': MOVIMENTA_ESTOQUE,
  'GET inventarios': CONSULTA_ESTOQUE,
  'GET inventarios/:id': CONSULTA_ESTOQUE,
  'POST inventarios': MOVIMENTA_ESTOQUE,
  'PUT inventarios/:id/itens': MOVIMENTA_ESTOQUE,
  'DELETE inventarios/:id/itens/:variacaoId': MOVIMENTA_ESTOQUE,
  'POST inventarios/:id/finalizar': MOVIMENTA_ESTOQUE,
  'POST inventarios/:id/cancelar': MOVIMENTA_ESTOQUE,
  'POST importacoes/simular': ['cadastros.gerenciar', 'estoque.movimentar'],
  'POST importacoes': ['cadastros.gerenciar', 'estoque.movimentar'],

  // Fase 4 — vendas
  'GET vendas/parametros': VENDAS,
  'GET vendas': VENDAS,
  'GET vendas/:id': VENDAS,
  'POST vendas': VENDAS,
  // V6: o vendedor chega à rota e cancela com a autorização do gerente; sem ela, o serviço
  // exige `vendas.cancelar` (vendas.test.ts, "devolve ao estoque, registra quem e por quê").
  'POST vendas/:id/cancelar': VENDAS,
  'POST autorizacoes': VENDAS,
  'GET formas-pagamento': VENDAS,
  'POST formas-pagamento': CADASTROS,
  'PATCH formas-pagamento/:id': CADASTROS,

  // Fase 5 — reposição
  'GET reposicao': CONSULTA_ESTOQUE,
  'GET reposicao/resumo': CONSULTA_ESTOQUE,
  'GET reposicao/fornecedores': CONSULTA_ESTOQUE,
  'GET reposicao/compra': CONSULTA_ESTOQUE,
  'PUT reposicao/minimo-maximo': MOVIMENTA_ESTOQUE,

  // Fase 6 — relatórios (gerente e administrador)
  'GET relatorios/resumo': RELATORIOS,
  'GET relatorios/vendas': RELATORIOS,
  'GET relatorios/produtos': RELATORIOS,
  'GET relatorios/estoque-parado': RELATORIOS,
  'GET relatorios/movimento': RELATORIOS,

  // Fase 7 — devoluções. Dinheiro exige `vendas.reembolsar` ou autorização, dentro do serviço.
  'GET devolucoes': VENDAS,
  'GET devolucoes/vale': VENDAS,
  'GET devolucoes/:id': VENDAS,
  'POST devolucoes': VENDAS,
  'POST devolucoes/:id/cancelar': ['vendas.cancelar'],

  // Fase 8 — etiquetas. Modelos e códigos internos são cadastro.
  'GET etiquetas/modelos': ETIQUETAS,
  'POST etiquetas/modelos': CADASTROS,
  'PATCH etiquetas/modelos/:id': CADASTROS,
  'POST etiquetas/dados': ETIQUETAS,
  'POST etiquetas/impressoes': ETIQUETAS,
  'GET etiquetas/pendentes': ETIQUETAS,
  'POST etiquetas/codigos-internos': CADASTROS,
};

/** Pedem senha: limite de tentativas por IP (A4), cada uma com o seu contador. */
const COM_LIMITE_DE_TENTATIVAS = ['POST auth/login', 'PUT auth/senha', 'POST autorizacoes'];

interface RotaDeclarada {
  chave: string;
  acesso: Acesso;
  limiteTentativas: boolean;
}

const caminhos = (valor: unknown): string[] =>
  (Array.isArray(valor) ? valor : [valor ?? '']).map((c) => String(c));

const juntar = (...partes: string[]) =>
  partes
    .flatMap((p) => p.split('/'))
    .filter(Boolean)
    .join('/');

/** Lê de cada controller o que a GuardaAcesso usa: @Publico e @RequerPermissao (método e classe). */
function rotasDeclaradas(app: NestExpressApplication): RotaDeclarada[] {
  const reflector = new Reflector();
  const rotas: RotaDeclarada[] = [];
  for (const modulo of app.get(ModulesContainer).values()) {
    for (const wrapper of modulo.controllers.values()) {
      const classe = wrapper.metatype as (new (...args: never[]) => object) | null;
      if (!classe) continue;
      const base = caminhos(Reflect.getMetadata(PATH_METADATA, classe));
      for (const nome of Object.getOwnPropertyNames(classe.prototype)) {
        if (nome === 'constructor') continue;
        // Pelo descritor: ler um getter do protótipo o executaria fora de uma instância.
        const handler = Object.getOwnPropertyDescriptor(classe.prototype, nome)?.value as unknown;
        if (typeof handler !== 'function') continue;
        const caminho = Reflect.getMetadata(PATH_METADATA, handler) as unknown;
        if (caminho === undefined) continue;
        const metodo = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
        const alvos = [handler, classe];
        const publica = reflector.getAllAndOverride<boolean>(CHAVE_PUBLICO, alvos) === true;
        const permissoes = reflector.getAllAndMerge<Permissao[]>(CHAVE_PERMISSOES, alvos);
        const guardas = [
          ...((Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[]) ?? []),
          ...((Reflect.getMetadata(GUARDS_METADATA, classe) as unknown[]) ?? []),
        ];
        for (const b of base) {
          for (const c of caminhos(caminho)) {
            rotas.push({
              chave: `${metodo} ${juntar(b, c)}`,
              // Pública não passa pela conferência de permissões; com permissão, a ordem não importa.
              acesso: publica ? PUBLICA : permissoes.length === 0 ? SESSAO : [...permissoes].sort(),
              limiteTentativas: guardas.includes(ThrottlerGuard),
            });
          }
        }
      }
    }
  }
  return rotas;
}

/** O que o Express realmente atende (prefixo /api/v1 incluído pelo Nest). */
function rotasDoServidor(app: NestExpressApplication): string[] {
  const express = app.getHttpAdapter().getInstance() as {
    router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] };
  };
  const prefixo = `/${PREFIXO_API}/`;
  return express.router.stack.flatMap((camada) => {
    const r = camada.route;
    if (!r) return [];
    expect(r.path.startsWith(prefixo), `rota fora do prefixo: ${r.path}`).toBe(true);
    return Object.keys(r.methods)
      .filter((m) => r.methods[m])
      .map((m) => `${m.toUpperCase()} ${r.path.slice(prefixo.length)}`);
  });
}

let app: NestExpressApplication;
let rotas: RotaDeclarada[];

beforeAll(async () => {
  // Só metadados: a aplicação sobe sem consultar o banco (o endereço não precisa existir).
  app = await criarApp(
    carregarEnv({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://ninguem:nada@127.0.0.1:1/nada',
      DOCS_HABILITADA: 'false',
    }),
  );
  await app.init();
  rotas = rotasDeclaradas(app);
});
afterAll(() => app.close());

describe('inventário de rotas × permissões (A1, §6)', () => {
  it('a matriz de permissões do código é a da seção 6', () => {
    const doCodigo = Object.fromEntries(
      Object.entries(MATRIZ_PERMISSOES).map(([p, papeis]) => [p, [...papeis]]),
    );
    expect(doCodigo).toEqual(MATRIZ_SECAO_6);
  });

  it('toda rota da aplicação está na tabela esperada, e toda rota da tabela existe', () => {
    const chaves = rotas.map((r) => r.chave);
    expect(new Set(chaves).size, 'rota declarada duas vezes').toBe(chaves.length);
    const novas = chaves.filter((c) => !(c in ESPERADO));
    const sumiram = Object.keys(ESPERADO).filter((c) => !chaves.includes(c));
    expect(
      { novas, sumiram },
      'Rota nova: decida a permissão (@RequerPermissao, §6) e acrescente na tabela ESPERADO.',
    ).toEqual({ novas: [], sumiram: [] });
    expect(chaves).toHaveLength(105);
  });

  it('cada rota exige exatamente a permissão esperada', () => {
    const diferentes = rotas
      .filter((r) => JSON.stringify(r.acesso) !== JSON.stringify(normalizar(ESPERADO[r.chave])))
      .map((r) => ({ rota: r.chave, declarada: r.acesso, esperada: ESPERADO[r.chave] }));
    expect(diferentes).toEqual([]);
  });

  it('sem permissão, só as rotas da lista: login e saúde públicas; as demais só com sessão', () => {
    const semPermissao = rotas
      .filter((r) => !Array.isArray(r.acesso))
      .map((r) => `${r.chave} (${String(r.acesso)})`)
      .sort();
    expect(semPermissao).toEqual([
      'GET auth/sessao (SESSAO)',
      'GET empresa (SESSAO)',
      'GET lojas (SESSAO)',
      'GET saude (PUBLICA)',
      'POST auth/login (PUBLICA)',
      'POST auth/logout (SESSAO)',
      'PUT auth/senha (SESSAO)',
      'PUT auth/sessao/loja (SESSAO)',
    ]);
  });

  it('o limite de tentativas por IP (A4) está no login, na troca de senha e na liberação do gerente', () => {
    expect(
      rotas
        .filter((r) => r.limiteTentativas)
        .map((r) => r.chave)
        .sort(),
    ).toEqual([...COM_LIMITE_DE_TENTATIVAS].sort());
  });

  it('o vendedor não alcança nenhuma rota de gestão', () => {
    const doVendedor = rotas
      .filter(
        (r) =>
          r.acesso !== PUBLICA &&
          (r.acesso === SESSAO ||
            r.acesso.every((p) => (MATRIZ_PERMISSOES[p] as readonly Papel[]).includes('VENDEDOR'))),
      )
      .map((r) => r.chave);
    const gestao =
      /^(POST|PATCH|PUT|DELETE) (usuarios|lojas|empresa|categorias|marcas|cores|materiais|fornecedores|produtos|variacoes|aparelhos|formas-pagamento|entradas|saidas|inventarios|importacoes|reposicao|estoque)\b|^GET (usuarios|auditoria|fornecedores|relatorios|estoque\/conferencia)\b/;
    expect(doVendedor.filter((c) => gestao.test(c))).toEqual([]);
  });

  it('o servidor HTTP não atende nenhuma rota fora do inventário', () => {
    const doServidor = rotasDoServidor(app).sort();
    expect(doServidor).toEqual(rotas.map((r) => r.chave).sort());
  });
});

function normalizar(acesso: Acesso | undefined): Acesso | undefined {
  return Array.isArray(acesso) ? [...acesso].sort() : acesso;
}
