# Relatório de QA — `main` (`347ceec`, Fases 0–8) — 2026-12-17

| Campo      | Valor                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| Tarefa     | T010 — testes, CI e prontidão para produção (auditoria antes da Fase 9)                              |
| Agente     | `qa-devops`, não interativo                                                                          |
| Código     | branch `fase-9-pedidos-compra` = `main` = `origin/main` = `347ceec` (só `docs/projeto/` fora do git) |
| Ambiente   | desenvolvimento local: Node 24.23.0, pnpm 12.26.0, PostgreSQL 18.7 (Docker, porta 5433)              |
| Execução   | 2026-12-17, 08:39–08:42 (horário de Brasília)                                                        |
| Fora daqui | revisão do código de negócio (T009); documentação × código (T008)                                    |

Premissas:

- **[PREMISSA]** A `main` do GitHub é a mesma do disco: `git rev-parse` dá `347ceec` para `HEAD`, `main` e
  `origin/main`. Não rodei `git fetch`.
- **[PREMISSA]** "Seguir o desenvolvimento" é começar a Fase 9 sobre esta `main`. "Produção" é a fase
  "colocar no ar", que é a última do plano (`docs/arquitetura.md` §7).
- **[PREMISSA]** As regras de proteção da branch `main` no GitHub (checagens obrigatórias, revisão)
  não foram conferidas, porque a API precisa de autenticação para isso e o `gh` não está instalado.

---

## 1. Resumo da execução

| #   | Comando             | Resultado | Totais                                                                               | Tempo  |
| --- | ------------------- | --------- | ------------------------------------------------------------------------------------ | ------ |
| 1   | `pnpm lint`         | Passou    | ESLint sem erros nem avisos (saída 0)                                                | 5,8 s  |
| 2   | `pnpm typecheck`    | Passou    | `shared`, `api` e `web`: 0 erros                                                     | 8,0 s  |
| 3   | `pnpm test`         | Passou    | **307/307**: shared 93 (9 arquivos), web 13 (3), api 201 (18); 0 pulados             | 29,0 s |
| 4   | `pnpm build`        | Passou    | `shared` e `api` (tsc), `web` (Vite: 8.317 módulos, JS 1.147,89 kB / 340,35 kB gzip) | 6,4 s  |
| 5   | `pnpm e2e`          | Passou    | **7/7** (Playwright + Chrome, 6 workers), passaram na primeira execução              | 38,1 s |
| —   | `pnpm format:check` | Passou    | "All matched files use Prettier code style!"                                         | —      |
| —   | `pnpm audit --prod` | Passou    | "No known vulnerabilities found"                                                     | —      |
| —   | `pnpm audit` (tudo) | Avisos    | 5 moderadas, todas em dependências de desenvolvimento (ver §8)                       | —      |

**Indicadores:** 314 testes automatizados executados (307 unidade/integração + 7 E2E). 314 aprovados (100%),
0 reprovados, 0 pulados, 0 falhas críticas ou bloqueantes. **Cobertura de código:** não medida, porque não há
provedor de cobertura instalado (`@vitest/coverage-*` só aparece como dependência opcional no lockfile) e a tarefa
proíbe mexer na configuração. Uma cobertura alta também não garantiria qualidade. A avaliação de cobertura deste
relatório é **por risco** (§4).

O resultado é igual ao da última execução conhecida (2026-12-14, `347ceec`): 93 + 13 + 201 + 7, CI verde.

---

## 2. Funcionalidades testadas

As suítes cobrem as Fases 0–8: login, sessão, perfis e permissões, empresa, lojas, usuários e auditoria (0);
catálogo de aparelhos, categorias e tipos, marcas, cores, materiais e fornecedores (1); produtos, variações,
grade, códigos de barras e busca (2); saldos, entradas, saídas, inventário, extrato, conferência e importação de
planilha (3); caixa, descontos, pagamentos, idempotência, cancelamento e autorização do gerente (4); reposição e
mínimo/máximo em massa (5); relatórios (6); trocas, devoluções e vale-troca (7); etiquetas e EAN-13 (8). Também
cobrem a interface servida pela API (`WEB_DIST`).

---

## 3. Testes executados (evidências)

### 3.1 `pnpm test` (Vitest)

```
packages/shared test:  Test Files  9 passed (9)
packages/shared test:       Tests  93 passed (93)
apps/web test:         Test Files  3 passed (3)
apps/web test:              Tests  13 passed (13)
apps/api test:         Test Files  18 passed (18)
apps/api test:              Tests  201 passed (201)
apps/api test:           Duration  27.24s
```

- A API usou **Testcontainers** com um PostgreSQL 18 descartável. `TEST_DATABASE_URL` não estava definida, então o
  banco de desenvolvimento não foi usado. O `global-setup.ts` cria um banco-modelo vazio e aplica as **14 migrações
  do zero**, e cada arquivo de teste clona esse modelo. Isso confirma que as migrações estão em ordem e podem ser
  reaplicadas num banco vazio.
- A única linha `ERROR` no log é esperada: `Error: falha simulada no fim da venda`
  (`vendas.test.ts:777`), do teste que prova que a venda é atômica (V1).
- Não há `.skip`, `.only`, `.todo` nem `fixme` em `apps/api`, `apps/web/src`, `apps/web/e2e` ou
  `packages/shared/src`.

### 3.2 `pnpm build` e espera da API

O build terminou com saída 0. Depois dele, `GET /api/v1/saude` respondeu **200** em 6 verificações seguidas, de
08:41:13 a 08:41:25, e só então o E2E começou.

### 3.3 `pnpm e2e` (Playwright)

```
✓ etiquetas.spec.ts   › etiquetas: modelo, lista da entrada, código interno, impressão e pendentes (15.6s)
✓ relatorios.spec.ts  › relatórios: resumo, vendas, produtos, estoque parado e movimento batem com o histórico (17.4s)
✓ devolucoes.spec.ts  › troca: devolução em vale-troca usada no caixa, estoque e vendas conferem (20.9s)
✓ reposicao.spec.ts   › reposição: mínimo e máximo, alerta depois da venda e lista de compra (21.7s)
✓ catalogo.spec.ts    › cadastra produtos pela grade e encontra nas consultas da especificação (25.1s)
✓ estoque.spec.ts     › carga por planilha, entrada, saída, inventário e conferência (28.6s)
✓ vendas.spec.ts      › caixa: venda, troco, cancelamento e desconto liberado pelo gerente (20.7s)
7 passed (37.4s)
```

O limite de login não foi atingido, então não houve nova execução. O E2E **grava dados de teste** no banco de
desenvolvimento. Esses dados só são inseridos, com um sufixo por execução, e nada é apagado. `apps/web/test-results`
foi removido ao final.

### 3.4 Verificações complementares (somente leitura)

| Verificação                                                                           | Resultado                                                                                                   |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `drizzle-kit check` sobre uma **cópia** de `apps/api/drizzle` (no rascunho da sessão) | "Everything's fine"                                                                                         |
| `drizzle-kit generate` sobre a mesma cópia (schema × migrações)                       | "No schema changes, nothing to migrate": schema e SQL em sincronia                                          |
| Banco de desenvolvimento: `select count(*) from drizzle.__drizzle_migrations`         | 14, igual ao `_journal.json`                                                                                |
| Cabeçalhos de `GET /api/v1/saude` (Helmet)                                            | CSP, HSTS (1 ano, `includeSubDomains`), `nosniff`, `X-Frame-Options`, `Referrer-Policy`; sem `X-Powered-By` |
| `GET /api/v1/vendas` sem cookie                                                       | 401                                                                                                         |
| CI no GitHub (API pública), 3 últimas execuções na `main`                             | `347ceec`, `6ee7a44` e `e6eb674`: `success`. As 10 últimas execuções também estão verdes                    |

---

## 4. Cobertura por risco (matriz por grupo de regras, `docs/arquitetura.md` §5)

Legenda: **Sim** = há teste automatizado que falha se a regra quebrar. **Parcial** = cobre parte. **Não** = lacuna.
**n.a.** = não se aplica.

| Grupo                     | Sucesso | Erro | Permissão | Outra empresa | Duplicidade | Concorrência |
| ------------------------- | ------- | ---- | --------- | ------------- | ----------- | ------------ |
| **A** Acesso e segurança  | Sim     | Sim  | Parcial   | Sim           | Sim         | Sim          |
| **K** Catálogo            | Sim     | Sim  | Sim       | Sim           | Sim         | Não          |
| **E** Estoque e custo (C) | Sim     | Sim  | Sim       | Parcial       | Sim         | Sim          |
| **V** Vendas              | Sim     | Sim  | Sim       | Sim           | Sim         | Parcial      |
| **R** Reposição           | Sim     | Sim  | Sim       | Sim           | Sim         | n.a.         |
| **D** Trocas e devoluções | Sim     | Sim  | Sim       | Parcial       | Sim         | Parcial      |
| **ET** Etiquetas          | Sim     | Sim  | Sim       | Sim           | Sim         | Não          |

### 4.1 O que está bem coberto

- **A:** a guarda é global (`APP_GUARD`) e só `saude` e `auth/login` são públicas. Há testes de 401 sem cookie,
  cookie adulterado e sessão expirada. A3 (mesma mensagem), A4 (429 no login), A5 (sessões encerradas), A6
  (inclusive com dois admins rebaixando um ao outro ao mesmo tempo) e A7 têm teste. A8 é coberta pela auditoria
  testada em usuários, empresa, cadastros, produtos, fornecedores e mínimo/máximo, e a tabela `auditoria` recusa
  UPDATE, DELETE e TRUNCATE.
- **E:** é o ponto mais forte da suíte. Há testes de 20 saídas simultâneas com saldo 10, de documentos com os mesmos
  SKUs em ordens opostas (sem deadlock), de 80 transações paralelas direto no núcleo e de operações misturadas com
  inventário. Em todos, saldo = soma das movimentações, e a conferência não acusa divergência. `movimentacoes` recusa
  UPDATE, DELETE e TRUNCATE (P0H01), e o banco recusa saldo negativo sem autorização.
- **V:** a venda é atômica, inclusive com falha simulada depois da baixa. A idempotência vale para cliques
  simultâneos, e vendas simultâneas que disputam o mesmo estoque entram inteiras ou não entram. O preço alterado é
  recusado, o limite de desconto vem da configuração e o cancelamento acontece uma vez só. O banco não deixa alterar
  venda, itens nem pagamentos.
- **D:** há testes de dois caixas usando o mesmo vale, de duas devoluções da última unidade ao mesmo tempo, de
  idempotência com duplo clique, de valores acumulados (D2) e de reflexo no fechamento e nos relatórios (D7).

### 4.2 Lacunas de teste, da mais perigosa para a menos

| #   | Regra                   | Lacuna                                                                                                                                                                                                                                           | Risco se quebrar                                                                                                                                                                   | Gravidade |
| --- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| L1  | todas (CI)              | **O E2E não roda no CI.** Os 7 fluxos de navegador só rodam na máquina local, com o `pnpm dev` no ar.                                                                                                                                            | Uma regressão na interface (telas, proxy, sessão no navegador) entra na `main` com o CI verde.                                                                                     | Alta      |
| L2  | D6, D5                  | Falta teste de concorrência entre **cancelar a devolução** e **uma venda que paga com o mesmo vale**.                                                                                                                                            | O vale é gasto numa venda finalizada depois de cancelado: a loja perde o valor e o saldo do vale fica errado.                                                                      | Alta      |
| L3  | D8, V6, D1              | Falta teste de concorrência entre **cancelar a venda** e **registrar uma devolução dela**.                                                                                                                                                       | A venda é cancelada (estorno ao estoque) e a devolução também é confirmada (DEVOLUCAO ao estoque, vale ou dinheiro). O resultado é estoque inflado e reembolso de venda cancelada. | Alta      |
| L4  | A4 (decisão 2026-12-11) | `POST /autorizacoes` tem `ThrottlerGuard`, mas **nenhum teste confere o 429**. Só o login tem teste de limite.                                                                                                                                   | Alguém tenta adivinhar a senha do gerente no caixa por força bruta e consegue liberar desconto, saldo negativo ou cancelamento.                                                    | Média     |
| L5  | A2, E                   | A **importação de planilha** não tem teste com outra empresa: um SKU ou código de barras igual ao de outra empresa deveria criar um item novo e não tocar no alheio. Também não há teste de duas importações simultâneas.                        | Dados de outra empresa seriam alterados ou expostos quando houver mais de uma empresa, o que o modelo já prevê (decisão 1).                                                        | Média     |
| L6  | A1, §6                  | **Não há teste que percorra todas as 105 rotas** e confira a permissão declarada contra a matriz §6. Hoje uma rota nova sem `@RequerPermissao` fica liberada para qualquer perfil logado sem que nenhum teste falhe.                             | Um vendedor passa a ver custo ou alterar cadastro por uma rota esquecida. O risco cresce a cada fase nova, como a 9.                                                               | Média     |
| L7  | E7, V6, D6              | Cancelamento **simultâneo** do mesmo documento (entrada, saída, venda, devolução) não tem teste. Só há o caso sequencial (`JA_CANCELADA`, 409).                                                                                                  | Estorno duplicado. O índice único `movimentacoes_estorna_uk` deve barrar isso no banco, mas nenhum teste prova.                                                                    | Média     |
| L8  | D (histórico)           | Os gatilhos de imutabilidade de `devolucoes` (só cancelamento), `devolucoes_itens` e `vendas_vales` **não têm teste direto**. Os de `auditoria`, `movimentacoes`, `vendas*` e `impressoes_etiquetas*` têm.                                       | Uma migração futura pode remover um gatilho sem que nada falhe, e o histórico de vales e devoluções passaria a aceitar alteração.                                                  | Média     |
| L9  | Config.                 | `carregarEnv` não tem teste: falta conferir que a API para com `DATABASE_URL` ausente e com `NODE_ENV=production` sem `COOKIE_SEGURO=true`.                                                                                                      | Uma regressão deixa a produção subir com cookie sem `Secure`, que poderia ser enviado por HTTP.                                                                                    | Média     |
| L10 | D (isolamento)          | O teste de devolução por outra empresa aceita `[404, 422]`, uma asserção frouxa.                                                                                                                                                                 | Pouco. O isolamento continua coberto, mas sem fixar o contrato.                                                                                                                    | Baixa     |
| L11 | K1, ET1                 | Não há concorrência na criação do mesmo SKU ou código de barras, nem na geração de códigos internos ao mesmo tempo. Há índice único e `EXCLUDE` no banco.                                                                                        | O usuário vê 409 genérico em vez de mensagem clara. A duplicidade é barrada pelo banco.                                                                                            | Baixa     |
| L12 | Interface               | Os testes de unidade da interface são só 13 (planilhas e formulário de produto). Os 7 E2E entram como **administrador**: nenhum confere a tela do vendedor (menus e custos ocultos), erro de login, 429, logout ou sessão expirada no navegador. | Regressões visuais e de perfil só aparecem no uso. A API, porém, já esconde os custos (teste de integração).                                                                       | Baixa     |
| L13 | ET5, ET6                | A leitura física dos códigos impressos foi conferida à mão (zbar, Fase 8) e não faz parte da suíte. A impressora e o papel da loja ainda não são conhecidos.                                                                                     | Uma etiqueta impressa fora de escala pode não ser lida no caixa.                                                                                                                   | Baixa     |

Já existem no código as travas de linha que tratam L2, L3 e L7 (`.for('update')` em `vendas.service.ts`,
`devolucoes.service.ts`, `entradas.service.ts` e `saidas.service.ts`). **[HIPÓTESE]** Elas devem impedir as
corridas descritas. Um teste com `Promise.all` que falhe quando a trava for removida confirmaria isso, como os
testes da Fase 3 já fazem.

---

## 5. Testes automatizados implementados

Nenhum. A tarefa proíbe alterar código, testes, pipeline e configuração. Os testes que faltam ficam como
recomendação em §11.

---

## 6. Pipeline de CI (`.github/workflows/ci.yml`)

| Item                                                   | Situação                                                                                                                                                                                                                 |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gatilhos                                               | `push` na `main` e `pull_request`                                                                                                                                                                                        |
| Lint / formatação / tipos / testes / build             | Sim: `lint`, `format:check`, `typecheck`, `test` (Testcontainers no Docker do runner), `build`                                                                                                                           |
| E2E                                                    | **Não** (L1)                                                                                                                                                                                                             |
| Auditoria de dependências, SAST, varredura de segredos | **Não**. Não há Dependabot (`.github/` só tem `workflows/`)                                                                                                                                                              |
| Build da imagem Docker                                 | **Não**. O `Dockerfile` pode quebrar sem que o CI perceba                                                                                                                                                                |
| Algo ignorado em silêncio                              | **Nada**: nenhum `continue-on-error`, `\|\| true` ou teste pulado                                                                                                                                                        |
| Cache                                                  | Sim: `actions/setup-node` com `cache: pnpm`, `pnpm install --frozen-lockfile`                                                                                                                                            |
| Versões fixadas                                        | pnpm fixo (`packageManager: pnpm@12.26.0`) e lockfile congelado. Node pela `.nvmrc` = `24` (só a versão principal). Actions por tag principal (`@v7`, `@v6`), não por SHA. Imagem `postgres:18-alpine` por tag flutuante |
| Permissões do token                                    | Sem bloco `permissions:`: vale o padrão do repositório                                                                                                                                                                   |
| Tempo                                                  | Cerca de 1,5 min por execução (`347ceec`: de 19:55:42 a 19:57:09 UTC)                                                                                                                                                    |
| Proteção da `main`                                     | Não verificada **[PREMISSA]**                                                                                                                                                                                            |

---

## 7. Ambiente e configuração

**Variáveis lidas pelo código × `.env.example`:**

| Variável                                                                                                                                    | Lida em                                | No `.env.example`?                              |
| ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ----------------------------------------------- |
| `NODE_ENV`, `PORTA`, `DATABASE_URL`, `SESSAO_DURACAO_HORAS`, `COOKIE_SEGURO`, `CONFIAR_PROXY`, `LOGIN_LIMITE_POR_MINUTO`, `DOCS_HABILITADA` | `apps/api/src/config/env.ts`           | Sim                                             |
| `WEB_DIST`                                                                                                                                  | `env.ts`                               | Sim (comentada, com explicação)                 |
| `SEED_EMPRESA_NOME`, `SEED_LOJA_NOME`, `SEED_ADMIN_NOME`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_SENHA`                                            | `scripts/seed.ts`                      | Sim                                             |
| **`DATABASE_POOL_MAX`** (opcional, padrão 10, 1–100)                                                                                        | `env.ts`                               | **Não**                                         |
| `TEST_DATABASE_URL`                                                                                                                         | `test/global-setup.ts`                 | Não. Está documentada no README                 |
| `E2E_EMAIL`, `E2E_SENHA`, `E2E_URL`, `E2E_CANAL`                                                                                            | `playwright.config.ts`, `e2e/apoio.ts` | Não. Estão comentadas no `playwright.config.ts` |

- **A API falha cedo:** `carregarEnv` valida tudo com Zod na partida e lista os problemas. `DATABASE_URL` é
  obrigatória, e em produção `COOKIE_SEGURO` precisa ser `true`. O `WEB_DIST` sem `index.html` também interrompe a
  partida. `migrar.js` sai com código 1 sem `DATABASE_URL`, e o seed valida `SEED_*` e recusa a senha de exemplo em
  produção. A API **não** testa a conexão com o banco na partida: com o banco fora do ar ela sobe, mas a rota
  `saude` dá erro, o que basta como sinal de prontidão.
- **`DOCS_HABILITADA` tem padrão `true`.** Em produção, `/api/docs` fica aberto a menos que alguém defina `false`, e
  o comando de produção do README não define. Sem sessão, a documentação não dá acesso a nada, mas expõe o mapa
  completo da API.
- `.env` está no `.gitignore` (`.env`, `.env.*`, `!.env.example`) e no `.dockerignore`. No git só está o
  `.env.example`. O `.env` não foi lido.

---

## 8. Segurança (no escopo de testes e operação)

- `pnpm audit --prod`: **nenhuma vulnerabilidade conhecida**.
- `pnpm audit` com as dependências de desenvolvimento: **5 moderadas**, nenhuma na imagem de produção, que é
  instalada com `pnpm deploy --prod`:
  - `esbuild <=0.24.2` (GHSA-67mh-4wv8-2f99), via `drizzle-kit > @esbuild-kit/esm-loader`;
  - `minimatch` (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4) e `glob` (GHSA-3g3m-2fjr-6pw4, GHSA-c6wh-w8c3-cv3g),
    via `@testcontainers/postgresql > testcontainers`.
- Cabeçalhos de segurança, cookie `httpOnly`/`SameSite=Lax` (com teste), hash do token no banco (com teste) e
  `x-powered-by` desligado.
- **Os gatilhos de imutabilidade podem ser contornados por um superusuário.** Os próprios testes fazem isso com
  `set local session_replication_role = replica` para recuar datas. Em produção, a aplicação deve conectar com um
  usuário que não seja superusuário nem dono das tabelas, e as migrações devem rodar com outro usuário. Sem isso, a
  regra "histórico imutável" depende de ninguém ter acesso ao banco.
- O limite de tentativas fica em memória, por instância, e não há limite global da API (limitação já registrada na
  Fase 0).
- Não executado: SAST (Semgrep), DAST (OWASP ZAP) e varredura de segredos no histórico do git.

---

## 9. Performance

- Duração das suítes: API 27 s (201 testes, banco real), E2E 37 s. A importação de 5.000 linhas fica dentro do
  limite de tempo e de tamanho (teste `importacao.test.ts`).
- O pacote da interface sai num chunk único de 1.147,89 kB (340,35 kB gzip). O limite de aviso foi elevado de
  propósito para 1.200 kB, então é uma escolha da arquitetura e não um defeito.
- **[HIPÓTESE]** Os relatórios filtram `movimentacoes` por `loja_id` e `ocorrido_em`
  (`relatorios.service.ts:220, 315, 526–547`), mas o índice existente é `(loja_id, variacao_id, id)`. Com anos de
  histórico, o período deve percorrer todas as movimentações da loja. Um `EXPLAIN ANALYZE` com volume sintético
  confirmaria. Se confirmar, a correção é um índice `(loja_id, ocorrido_em)`.
- Limitações já registradas: busca com `ILIKE` sem `pg_trgm`, conferência que percorre todos os saldos e pendentes de
  etiqueta que percorrem o histórico.
- Não executado: teste de carga (k6 ou similar). Não há medição de tempo de resposta com volume nem com usuários
  simultâneos fora dos testes de concorrência.

---

## 10. Banco de dados

| Item                                      | Situação                                                                                                                                                                                                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migrações em ordem e reaplicáveis do zero | **Confirmado.** O `_journal.json` tem 14 entradas, de 0000 a 0013, e a suíte aplica todas num banco vazio a cada execução. Schema e SQL estão em sincronia (`drizzle-kit generate` sem diferença)                                                                                                 |
| Atualização com dados (versão N para N+1) | **Não testado.** Cada migração só é aplicada em banco vazio. Faltam ensaios de migração sobre uma cópia com dados                                                                                                                                                                                 |
| Rollback de migração                      | **Não existe.** O Drizzle só aplica migrações para frente. O caminho de volta é restaurar o backup ou publicar uma migração corretiva                                                                                                                                                             |
| Gatilhos de histórico                     | 10 tabelas protegidas: `auditoria`, `movimentacoes`, `vendas` (só cancelamento), `vendas_itens`, `vendas_pagamentos`, `devolucoes` (só cancelamento), `devolucoes_itens`, `vendas_vales`, `impressoes_etiquetas`, `impressoes_etiquetas_itens`. Faltam testes diretos para as 3 de devolução (L8) |
| Índices                                   | Os documentos têm `(loja_id, criado_em)`, os itens têm `UNIQUE(documento, variacao)` e as chaves de unicidade e idempotência existem. Ver a hipótese de `movimentacoes` em §9                                                                                                                     |
| Backup                                    | **Não há plano nem rotina** no repositório. O §8 da arquitetura cita "backup diário automático com restauração testada" como mitigação, mas isso ainda não existe                                                                                                                                 |

---

## 11. Recomendações

**Testes, para o fluxo do `engenheiro-revisor`.** Não são bloqueadores da Fase 9:

1. **L1:** criar um job de E2E no CI que suba o Postgres como serviço, rode migração e seed com credenciais de teste
   (secrets do CI), suba a API com `WEB_DIST` ou o `pnpm dev` e rode `pnpm e2e` com o Chromium do Playwright
   (`E2E_CANAL`). Nesse job, `LOGIN_LIMITE_POR_MINUTO` pode ser maior.
2. **L2 e L3:** escrever dois testes com `Promise.all`: cancelar a devolução × vender com o vale, e cancelar a venda ×
   devolver da venda. Eles devem afirmar que só uma operação vence, que saldo = soma das movimentações e que o saldo
   do vale fica consistente. O teste deve falhar se a trava for removida, como os da Fase 3.
3. **L4:** criar um ambiente com limite 3 e conferir 429 em `POST /autorizacoes`.
4. **L5:** importar, na empresa B, uma planilha com o SKU e o código de barras de um item da empresa A. A empresa A
   não pode mudar.
5. **L6:** escrever um teste que percorra o documento OpenAPI (ou o `Reflector`) e compare cada rota com uma tabela
   esperada de permissões, baseada no §6. Rotas sem permissão precisam estar numa lista explícita.
6. **L7, L8 e L9:** testar cancelamento duplo simultâneo, os gatilhos de devolução (UPDATE, DELETE, TRUNCATE e
   status) e `carregarEnv` (`DATABASE_URL` ausente e produção sem `COOKIE_SEGURO`).
7. **Fase 9:** o risco "recebimento parcial com concorrência" do PAINEL deve seguir o padrão dos testes da Fase 3,
   com N recebimentos paralelos do mesmo pedido e invariantes conferidos.

**CI**, que é configuração e fica como pedido:

- Somar `pnpm audit --prod --audit-level high`, Dependabot (npm + GitHub Actions) e `docker build` da imagem, sem
  publicar.
- Declarar `permissions: contents: read` e `concurrency` (cancelar execuções antigas do mesmo PR).
- Fixar as actions por SHA (ou aceitar a tag principal como decisão registrada) e fixar a versão completa do Node.

---

## 12. Pendências para a fase "colocar no ar"

Nada disto foi executado. É uma lista para planejar.

**O que já existe:**

- Imagem de produção com build em várias etapas, usuário `node` (sem root), `NODE_ENV=production`, dependências só
  de produção (`pnpm deploy --prod`), interface servida pela API (`WEB_DIST=/app/web`, uma origem, sem CORS) e
  migração como comando separado (`node dist/db/migrar.js`, que também sincroniza o catálogo de aparelhos).
- Saúde em `GET /api/v1/saude`, pública, com `select 1` no banco.
- Validação de configuração na partida, `COOKIE_SEGURO` obrigatório em produção, `CONFIAR_PROXY` para o IP real
  atrás do proxy, `enableShutdownHooks` (encerramento limpo) e Helmet com HSTS.
- Logs do Nest em texto (`log`, `warn`, `error`) e erros 500 registrados com stack. O cliente só vê "Erro interno".
- Limite de tentativas no login e na autorização do gerente.

**O que falta, por prioridade:**

| Prioridade | Pendência                                                                                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0         | **Backup automático** do PostgreSQL, diário e com retenção (o do provedor gerenciado ou `pg_dump` agendado), com **restauração testada** e documentada (RPO/RTO definidos)                                                            |
| P0         | **Plano de rollback:** backup antes de cada migração, migrações compatíveis com a versão anterior (expandir e depois contrair), imagens versionadas por tag (`v0.N.0`, ver `RELEASES.md`) e volta pela tag anterior                   |
| P0         | **HTTPS:** domínio, certificado e TLS no proxy ou balanceador do provedor, com `COOKIE_SEGURO=true` e `CONFIAR_PROXY=true`                                                                                                            |
| P0         | **Usuários do banco:** a aplicação sem superusuário e sem ser dona das tabelas (protege os gatilhos de histórico) e um usuário separado para as migrações                                                                             |
| P0         | `DOCS_HABILITADA=false` em produção, ou padrão `false` quando `NODE_ENV=production`                                                                                                                                                   |
| P1         | **Monitoramento:** verificação externa de disponibilidade em `/api/v1/saude`, captura de erros (Sentry ou similar), alertas (API fora, 5xx, banco), logs estruturados (JSON) com id de requisição e log de acesso sem dados sensíveis |
| P1         | **Pipeline de entrega:** build e publicação da imagem num registry, deploy em homologação, smoke test (saúde, login, consulta, venda de teste numa loja de homologação), aprovação manual e deploy em produção                        |
| P1         | **Ambiente de homologação** separado, com banco próprio e dados fictícios                                                                                                                                                             |
| P1         | Ensaiar `pnpm db:migrate` sobre uma **cópia com dados** da versão anterior antes de cada publicação                                                                                                                                   |
| P1         | Teste de carga mínimo (login, consulta do catálogo, venda, relatórios de 1 ano) e `EXPLAIN ANALYZE` das consultas de relatório com volume (§9)                                                                                        |
| P2         | Limite de tentativas em armazenamento compartilhado (Postgres ou Redis) antes de rodar mais de uma instância, limite global da API e bloqueio de conta após falhas                                                                    |
| P2         | `HEALTHCHECK` na imagem (ou no orquestrador), imagem base fixada por digest e Node fixado na versão completa                                                                                                                          |
| P2         | Documentar `DATABASE_POOL_MAX` no `.env.example` e dimensionar o pool conforme o limite de conexões do banco gerenciado                                                                                                               |
| P2         | Procedimento do seed em produção: rodar uma vez, com senha própria, e trocar a senha no primeiro acesso                                                                                                                               |
| P2         | Fuso: banco e servidor em UTC (o `docker-compose` de desenvolvimento usa `TZ: UTC`) **[PREMISSA]**. Os relatórios usam o `fusoHorario` da empresa                                                                                     |
| P2         | Impressora e papel de etiqueta da loja, para afinar os modelos prontos (lembrete do PAINEL, antes das Fases 15 e 16)                                                                                                                  |

---

## 13. Riscos

| Risco                                                                       | Impacto | Probabilidade                 | Mitigação                                                      |
| --------------------------------------------------------------------------- | ------- | ----------------------------- | -------------------------------------------------------------- |
| Uma regressão de interface entra na `main` porque o E2E não roda no CI (L1) | Médio   | Média                         | Job de E2E no CI. Até lá, rodar `pnpm e2e` antes de cada merge |
| Corrida entre devolução e venda ou vale (L2, L3) sem teste                  | Alto    | Baixa                         | As travas já existem. Faltam os testes de regressão            |
| Perda de dados em produção sem backup                                       | Crítico | Média, se publicar sem backup | P0 da §12                                                      |
| Uma rota nova sem permissão na Fase 9 (L6)                                  | Médio   | Média                         | Teste de inventário de rotas                                   |

---

## 14. Conclusões

**Seguir o desenvolvimento (Fase 9): APTA COM RESSALVAS.**
Os cinco comandos foram executados e passaram (lint, tipos, 307 testes de unidade e integração, build e 7 E2E). O
CI da `main` está verde, e nenhum teste está pulado ou ignorado. A suíte cobre bem as regras de maior risco, como
estoque, concorrência, atomicidade da venda, idempotência e isolamento entre empresas. As ressalvas não bloqueiam e
não são P0:

- o E2E não roda no CI (L1);
- faltam testes de concorrência entre devolução e cancelamento ou uso do vale (L2, L3);
- falta o teste do limite da autorização do gerente (L4);
- falta o isolamento entre empresas na importação (L5);
- falta o inventário de rotas × permissões (L6).

Convém tratá-las em T011, e L6 antes do merge da Fase 9.

**Prontidão para produção: NÃO APTA (ainda).**
Isso já era esperado, porque colocar no ar é a última fase. A imagem, a saúde, a validação de configuração e o
cookie seguro existem, mas faltam:

- backup com restauração testada;
- plano de rollback de migração;
- HTTPS e hospedagem definidos;
- separação dos usuários do banco;
- monitoramento e alertas;
- pipeline de entrega com homologação;
- `DOCS_HABILITADA=false` em produção.

Nenhum desses itens impede o desenvolvimento.

---

## 15. Arquivos

- Criado: `docs/qa/relatorio-main-2026-12-17.md` (este relatório).
- Alterado: `docs/projeto/tarefas/T010.md` (seção "Retorno").
- Removido: `apps/web/test-results/`, gerado pelo Playwright.
- Gerados pelo build e ignorados pelo git: `packages/shared/dist`, `apps/api/dist` e `apps/web/dist`.
- Nenhum código, teste, pipeline ou configuração foi alterado. Não houve commit, push, merge nem deploy.
