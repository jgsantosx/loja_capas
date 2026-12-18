# Relatório de QA — branch `correcoes-auditoria` (T013) — 2026-12-17

| Campo    | Valor                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------- |
| Tarefa   | T013 — testes que faltavam (L1–L9, itens 10, 11 e 12) e E2E no CI                                       |
| Agente   | `qa-devops`, não interativo                                                                             |
| Código   | branch `correcoes-auditoria` sobre `9a01799`, com as correções da T012 ainda sem commit                 |
| Ambiente | desenvolvimento local: Node 24.23.0, pnpm 12.26, PostgreSQL 18 (Testcontainers e Docker), Playwright    |
| Execução | 2026-12-17, 13:50–14:25 (horário de Brasília)                                                           |
| Veredito | **APTA COM RESSALVAS** para seguir ao merge na `main` (ressalvas na seção 8)                            |
| Fora     | L10–L13; mudanças de regra de negócio; correção de código de produção (achados só registrados, seção 6) |

Premissas:

- **[PREMISSA]** As travas foram retiradas numa **cópia** do código num diretório temporário, não no
  repositório: a API do `pnpm dev` recompila `apps/api/src` a cada gravação (`apps/api/scripts/dev.mjs`)
  e não podia ser reiniciada. Cada experimento parte de uma cópia nova do código atual, aplica uma
  única mutação, roda os testes e descarta a cópia: é o "tirar a trava e pôr de volta" sem tocar no
  repositório. Os testes rodam pela mesma configuração do Vitest e com o mesmo Testcontainers.
- **[PREMISSA]** No job E2E do CI, a interface roda pelo Vite na 5173 (com o proxy `/api` para a 3000),
  como no desenvolvimento, onde a suíte foi validada. A alternativa (servir o build pela API com
  `WEB_DIST`) não foi exercitada com o E2E.
- **[PREMISSA]** Nos testes de corrida entre duas operações diferentes (L2, L3), a ordem de chegada não
  é determinística: o teste aceita qualquer uma das duas como vencedora, mas exige que **só uma**
  aconteça e confere o estado final de cada desfecho.

---

## 1. Resumo da execução

| #   | Comando                                  | Resultado | Totais                                                                                             | Tempo  |
| --- | ---------------------------------------- | --------- | -------------------------------------------------------------------------------------------------- | ------ |
| 1   | `pnpm lint`                              | Passou    | ESLint sem erros nem avisos                                                                        | 5,5 s  |
| 2   | `pnpm typecheck`                         | Passou    | `shared`, `api` e `web` (inclui `e2e/` e `playwright.config.ts`): 0 erros                          | 8,0 s  |
| 3   | `pnpm test`                              | Passou    | **343/343**: shared 93 (9 arquivos), web 14 (3), api 236 (22); 0 pulados                           | 31,7 s |
| 4   | `pnpm exec prettier --check .`           | Passou    | todos os arquivos no padrão                                                                        | 3,4 s  |
| 5   | `pnpm audit --prod --audit-level high`   | Passou    | "No known vulnerabilities found"                                                                   | < 5 s  |
| 6   | E2E, só o spec novo (`vendedor.spec.ts`) | Passou    | 1/1 (6,7 s), 14:03                                                                                 | 8 s    |
| 7   | `pnpm e2e` (suíte completa)              | Passou    | **8/8** (catálogo, estoque, vendas, reposição, relatórios, devoluções, etiquetas, vendedor), 14:05 | 39,5 s |
| 8   | Arquivos com testes novos, 5 vezes       | Passou    | `devolucoes`, `vendas`, `estoque`, `importacao`, `auth`, `rotas`: 98/98 nas 5 rodadas              | —      |

Entre as execuções 6 e 7 passou mais de um minuto (limite de 10 logins por minuto por IP na API de
desenvolvimento). O `pnpm build` não foi rodado (reiniciaria a API do `pnpm dev`); a compilação da API
foi conferida pelo `typecheck` e, no ensaio do job E2E (seção 5), pelo `tsc -p tsconfig.build.json`
numa cópia.

### Contagem antes e depois

| Conjunto            | Antes (T012, sem commit) | Depois          | Novos |
| ------------------- | ------------------------ | --------------- | ----- |
| `packages/shared`   | 93 (9 arquivos)          | 93 (9 arquivos) | 0     |
| `apps/web` (Vitest) | 14 (3 arquivos)          | 14 (3 arquivos) | 0     |
| `apps/api`          | 214 (21 arquivos)        | 236 (22)        | 22    |
| **`pnpm test`**     | **321**                  | **343**         | 22    |
| E2E (Playwright)    | 7 (7 arquivos)           | 8 (8 arquivos)  | 1     |

---

## 2. Matriz: item → teste

Todos executados e aprovados nas rodadas da seção 1.

| Item | Lacuna | Teste (arquivo:linha)                                                                                                     | O que prova                                                                                                                                                                                                                                                              |
| ---- | ------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | L1     | `.github/workflows/ci.yml`, job `e2e`                                                                                     | Seção 5. YAML válido; ensaio local de migração, seed, API e login com os valores do workflow. Execução no GitHub pendente (push).                                                                                                                                        |
| 2    | L2     | `apps/api/test/devolucoes.test.ts:692` — cancelar a devolução × pagar venda com o vale dela                               | Só uma acontece. Cancelamento vence: venda 422 `VALE_INVALIDO`, saldo do vale 0, entrada do item devolvido estornada. Venda vence: cancelamento 422 `VALE_USADO`. Nenhuma venda paga com vale de devolução cancelada; conferência vazia.                                 |
| 3    | L3     | `apps/api/test/devolucoes.test.ts:759` — cancelar a venda × devolver dela                                                 | Só uma acontece. Cancelamento vence: devolução 422 `VENDA_CANCELADA`, venda sem devoluções. Devolução vence: cancelamento 422 `VENDA_COM_DEVOLUCAO`. Saldo e conferência batem.                                                                                          |
| 4    | L4     | `apps/api/test/auth.test.ts:252` — `POST /autorizacoes` com limite 3                                                      | 3 senhas erradas = 422; a 4ª, mesmo com a senha certa, = 429 `MUITAS_TENTATIVAS`; nenhuma autorização gravada.                                                                                                                                                           |
| 5    | L5     | `apps/api/test/importacao.test.ts:355` — SKU e código de barras iguais aos de outra empresa                               | A outra empresa cria o item dela (novo id); o item, o estoque e o extrato desta empresa ficam idênticos; contagem pelo SKU e pelo código acha o item de cada uma; cruzado dá 404.                                                                                        |
| 5    | L5     | `apps/api/test/importacao.test.ts:439` — a mesma planilha duas vezes ao mesmo tempo, e outra empresa em paralelo          | Uma grava; a outra é recusada (409) ou não muda nada. Por empresa: 1 produto, 2 SKUs, 10 unidades, 1 inventário. Ver o achado Q-01.                                                                                                                                      |
| 6    | L6     | `apps/api/test/rotas.test.ts` (7 testes, linhas 276–342)                                                                  | Tabela de 105 rotas × permissão tirada da §6; matriz do código = §6; lista explícita das 8 rotas sem permissão (2 públicas); 3 rotas com limite por IP; vendedor sem rota de gestão; Express sem rota fora do inventário.                                                |
| 7    | L7     | `apps/api/test/estoque.test.ts:403` (entrada e saída), `vendas.test.ts:692` (venda), `devolucoes.test.ts:805` (devolução) | Dois cancelamentos do mesmo documento ao mesmo tempo: um 200, outro 409 `JA_CANCELADA`; um estorno por movimentação; saldos e conferência batem.                                                                                                                         |
| 7    | L7     | `apps/api/test/estoque.test.ts:458` — índice `movimentacoes_estorna_uk`                                                   | Segunda barreira: o banco recusa um segundo estorno da mesma movimentação (23505).                                                                                                                                                                                       |
| 8    | L8     | `apps/api/test/devolucoes.test.ts:853` (`devolucoes_itens`, `vendas_vales`) e `:888` (`devolucoes`)                       | UPDATE, DELETE e TRUNCATE recusados com P0H01 e a mensagem exata; devolução só muda de CONFIRMADA para CANCELADA, uma vez; não volta, não muda valor, não é excluída.                                                                                                    |
| 9    | L9     | `apps/api/src/config/env.test.ts:7` (3 testes, junto dos de `DOCS_HABILITADA` da T012)                                    | Sem `DATABASE_URL` (ou vazia) não sobe; todos os problemas listados de uma vez; em produção, `COOKIE_SEGURO` ausente, `false` ou `0` recusado.                                                                                                                           |
| 10   | CI     | `.github/workflows/ci.yml`                                                                                                | `permissions: contents: read`, `concurrency` e `pnpm audit --prod --audit-level high` no job `verificar`.                                                                                                                                                                |
| 11   | T012   | `apps/api/test/vendas.test.ts:545` — venda com desconto liberado pelo gerente, 4 envios simultâneos                       | As 4 respostas 201 com a mesma venda; 1 venda pela chave; autorização marcada usada nessa venda; reutilizar a autorização numa venda nova dá 422 `AUTORIZACAO_INVALIDA`.                                                                                                 |
| 12   | L12    | `apps/web/e2e/vendedor.spec.ts:19`                                                                                        | Administrador vê "Valor total" e "Custo unitário"; vendedor (criado pela API, sufixo único) vê lista e detalhe da entrada sem "Valor", "R$", custo ou total, sem "Nova entrada" nem "Cancelar entrada"; "Imprimir etiquetas" abre Etiquetas com a quantidade da entrada. |

---

## 3. Conferência tirando as travas

Cada linha é um experimento numa cópia nova do código (premissa acima). "Falhou" é o resultado
esperado: o teste percebe a falta da proteção.

| Exp. | Mutação (arquivo:linha no código real)                                                                      | Testes que falharam                                                    | Como falharam                                                                                                 |
| ---- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| E0   | nenhuma (controle)                                                                                          | nenhum: `devolucoes.test.ts` 15/15                                     | —                                                                                                             |
| E1   | tira `.for('update')` da devolução ao reservar o vale (`devolucoes.service.ts:376`)                         | **L2** e o já existente "dois caixas não gastam o mesmo saldo do vale" | L2: cancelamento 200 **e** venda 201 FINALIZADA com o vale da devolução cancelada                             |
| E1b  | tira a trava do cancelamento da devolução (`devolucoes.service.ts:264`)                                     | **L2** e **L7 devolução**                                              | L2: as duas acontecem. L7: o perdedor recebe 409 `DUPLICIDADE` (índice) em vez de `JA_CANCELADA`              |
| E2   | tira a trava da venda ao registrar a devolução (`devolucoes.service.ts:88`)                                 | **L3** e o já existente "duas devoluções da última unidade"            | L3: venda CANCELADA **e** devolução CONFIRMADA da mesma venda                                                 |
| E3   | tira a trava do cancelamento da venda (`vendas.service.ts:312`)                                             | **L7 venda** e **L3**                                                  | L7: perdedor 409 `DUPLICIDADE`. L3: as duas requisições 500 por impasse no banco (40P01)                      |
| E4   | tira as travas dos cancelamentos de entrada e de saída (`entradas.service.ts:175`, `saidas.service.ts:182`) | **L7 entrada/saída**                                                   | perdedor da entrada 409 `DUPLICIDADE` em vez de `JA_CANCELADA`                                                |
| E4b  | tira só a trava da saída (`saidas.service.ts:182`)                                                          | **L7 entrada/saída**                                                   | perdedor da saída 409 `DUPLICIDADE`                                                                           |
| E5   | tira a correção da T012 no `catch` da venda (`vendas.service.ts:104-110`)                                   | **item 11**                                                            | um dos envios recebe 422 `AUTORIZACAO_INVALIDA` ("Esta autorização já foi usada") em vez da venda gravada     |
| E6a  | tira `@RequerPermissao` de `GET relatorios/resumo` (`relatorios.controller.ts:24`)                          | **L6**: 3 de 7                                                         | permissão diferente da tabela; rota a mais na lista "sem permissão"; vendedor alcança `GET relatorios/resumo` |
| E6b  | acrescenta `GET relatorios/exportar` sem permissão                                                          | **L6**: 4 de 7                                                         | "Rota nova: decida a permissão (@RequerPermissao, §6) e acrescente na tabela ESPERADO", e os 3 acima          |
| E7a  | tira da migração `0011` o gatilho `vendas_vales_somente_insercao` (cópia de `drizzle/`)                     | **L8** itens e vales                                                   | o UPDATE em `vendas_vales` passou                                                                             |
| E7b  | tira da migração `0011` o gatilho `devolucoes_sem_truncate`                                                 | **L8** devolução                                                       | o TRUNCATE em `devolucoes` só parou no gatilho de `devolucoes_itens` (mensagem diferente da esperada)         |
| E8   | tira `@UseGuards(ThrottlerGuard)` de `POST autorizacoes` (`vendas.controller.ts:83`)                        | **L4**                                                                 | 4ª tentativa 201 em vez de 429                                                                                |
| E9a  | tira a exigência de `COOKIE_SEGURO` em produção (`config/env.ts:42-44`)                                     | **L9** produção                                                        | `carregarEnv` não lançou erro                                                                                 |
| E9b  | `DATABASE_URL` opcional (`config/env.ts:12`)                                                                | **L9**: 2 testes                                                       | não lançou erro; a lista de problemas não tinha `DATABASE_URL`                                                |
| E10  | busca de SKU na importação sem filtrar a empresa (`importacao.service.ts:595`)                              | **L5** outra empresa                                                   | a linha da outra empresa achou o item desta                                                                   |
| E10b | busca de código de barras sem filtrar a empresa (`importacao.service.ts:610`)                               | **L5** outra empresa                                                   | idem pelo código de barras                                                                                    |
| E11  | atraso de 1,5 s depois de ler os cadastros, só numa das importações (`importacao.service.ts:120`)           | **L5** importações simultâneas (`importacao.test.ts:439`)              | as duas gravaram: 2 produtos, SKUs com sufixo `-2`, saldo em dobro. Ver Q-01                                  |

Observação: sem as travas de cancelamento (E1b, E3, E4), o índice único `movimentacoes_estorna_uk`
ainda impede o estorno em dobro (o perdedor recebe 409 `DUPLICIDADE`, "Registro duplicado."). Os
testes de L7 percebem a falta da trava pelo código do erro (`JA_CANCELADA` esperado), e o índice tem
teste próprio (`estoque.test.ts:458`).

---

## 4. Testes automatizados implementados

| Arquivo                            | Situação   | Testes novos | Motivo                                                                               |
| ---------------------------------- | ---------- | ------------ | ------------------------------------------------------------------------------------ |
| `apps/api/src/config/env.test.ts`  | modificado | 3            | L9 (o arquivo veio da T012 com os testes de `DOCS_HABILITADA`)                       |
| `apps/api/test/auth.test.ts`       | modificado | 1            | L4                                                                                   |
| `apps/api/test/vendas.test.ts`     | modificado | 2            | item 11 e L7 venda                                                                   |
| `apps/api/test/estoque.test.ts`    | modificado | 2            | L7 entrada/saída e índice de estorno                                                 |
| `apps/api/test/devolucoes.test.ts` | modificado | 5            | L2, L3, L7 devolução e L8 (2)                                                        |
| `apps/api/test/importacao.test.ts` | modificado | 2            | L5                                                                                   |
| `apps/api/test/rotas.test.ts`      | **criado** | 7            | L6                                                                                   |
| `apps/web/e2e/vendedor.spec.ts`    | **criado** | 1 (E2E)      | item 12 (L12)                                                                        |
| `apps/web/playwright.config.ts`    | modificado | —            | no CI: `forbidOnly` e relatório HTML (vira artefato quando falha); fora do CI, igual |
| `.github/workflows/ci.yml`         | modificado | —            | job `e2e` (L1) e item 10                                                             |

O teste de rotas monta a aplicação sem banco (`criarApp` com uma `DATABASE_URL` que não é usada),
percorre os controllers pelo `ModulesContainer`, lê o caminho, o método e as permissões com o
`Reflector` exatamente como o `GuardaAcesso` (`getAllAndOverride` para `@Publico`, `getAllAndMerge`
para `@RequerPermissao`) e confere também as rotas registradas no Express. Quem criar uma rota
precisa decidir a permissão e acrescentá-la na tabela `ESPERADO` do teste.

---

## 5. Pipeline CI/CD

### Job `verificar` (já existia)

Acrescentados: `permissions: contents: read` no workflow inteiro (nenhum passo publica nada);
`concurrency` com o grupo `ci-<número do PR ou sha>` e `cancel-in-progress` (um push novo no mesmo PR
cancela a verificação anterior; na `main`, cada commit tem a sua); e o passo
`pnpm audit --prod --audit-level high` antes dos testes.

### Job `e2e` (novo, L1)

| Etapa           | Como                                                                                                                                                                                                                                                                                            |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Banco           | serviço `postgres:18-alpine`, usuário, senha e banco `loja` (descartável, fictício), `TZ=UTC` como no `docker-compose.yml`, porta 5432, `pg_isready` como verificação de saúde                                                                                                                  |
| Variáveis       | todas no próprio job, fictícias: `DATABASE_URL`, `PORTA=3000`, `COOKIE_SEGURO=false`, `DOCS_HABILITADA=false`, `LOGIN_LIMITE_POR_MINUTO=100`, `SEED_*` (`admin@e2e.local`), `E2E_EMAIL`/`E2E_SENHA` iguais ao seed, `E2E_URL`, `E2E_CANAL=chromium`, `TZ=America/Sao_Paulo`. **Nenhum secret.** |
| Preparação      | checkout, pnpm, Node da `.nvmrc` com cache, `pnpm install --frozen-lockfile`, build do `shared` e da `api`, `pnpm db:migrate`, `pnpm db:seed`, `playwright install --with-deps chromium`                                                                                                        |
| Aplicação no ar | `node apps/api/dist/main.js` e `vite --port 5173 --strictPort` em segundo plano, com logs em `api.log` e `web.log`; espera até 60 s por `/api/v1/saude` e pela interface; se não responder, mostra os logs e falha                                                                              |
| Testes          | `pnpm e2e` (com `CI=true`, o Playwright grava também o relatório HTML e recusa `test.only`)                                                                                                                                                                                                     |
| Falha           | `actions/upload-artifact@v7` guarda `apps/web/playwright-report/`, `apps/web/test-results/`, `api.log` e `web.log` por 7 dias                                                                                                                                                                   |
| Tempo máximo    | 20 minutos                                                                                                                                                                                                                                                                                      |

O job `e2e` roda em paralelo ao `verificar` (não depende dele) e nenhum passo usa `continue-on-error`
ou `|| true`.

### Como foi validado aqui

- YAML lido sem erro pelo PyYAML 5.4 e pelo `yaml` 2.9 (YAML 1.2); cada bloco `run` passou no
  `bash -n`.
- Versões das actions conferidas com a última versão publicada de cada uma: `checkout` v7.0.1,
  `setup-node` v7.2.0, `pnpm/action-setup` v6.1.1, `upload-artifact` v7.0.2.
- Ensaio local das etapas do job com **os mesmos valores do workflow**, num PostgreSQL 18 descartável
  (container próprio, removido no fim) e num build da API feito numa cópia: `migrar` saída 0
  ("Migrações aplicadas."), `seed` saída 0 (empresa "Loja E2E", administrador `admin@e2e.local`),
  API no ar com `/api/v1/saude` = 200 `{"status":"ok","banco":"ok"}` e login com as credenciais
  fictícias = 200. Sem `.env`, os scripts seguem só com as variáveis do ambiente, como no runner.
- **Não ensaiado aqui:** `playwright install --with-deps` (precisa do runner), o Vite no runner e a
  execução do job no GitHub, que só acontece depois do push. **[VERIFICAR]** na primeira execução:
  tempo total, instalação do Chromium e o fuso (`TZ`) no navegador.

---

## 6. Falhas encontradas

### Q-01 — Duas importações simultâneas da mesma planilha podem duplicar produto e saldo — gravidade **Baixa**

- **Cenário:** a mesma planilha de carga inicial, com produtos **sem SKU e sem código de barras**,
  é enviada duas vezes quase ao mesmo tempo (duas abas, dois usuários ou a API direto).
- **Esperado:** uma importação grava; a outra é recusada ou não muda nada (é o que acontece quando
  as duas chegam uma depois da outra).
- **Obtido (E11, com atraso artificial):** as duas respondem 201 e gravam: 2 produtos com o mesmo
  nome, SKUs `CJ-IP13-AZL`/`CJ-IP13-AZL-2` e `CJ-IP13-PRT`/`CJ-IP13-PRT-2`, **20 unidades em vez de 10**
  e dois inventários. O teste do repositório (`importacao.test.ts:439`) falha nessa condição.
- **Sem o atraso:** não aconteceu em 15 pares simultâneos medidos à parte (sempre 201 + 409
  `DUPLICIDADE`, 1 produto, 10 unidades) nem nas execuções normais do arquivo (avulsa, 5 repetições e `pnpm test`); o teste fica verde.
- **Causa:** `apps/api/src/modulos/estoque/importacao.service.ts:120` lê os cadastros (produtos, SKUs,
  códigos) com `this.banco`, **fora** da transação que só abre na linha 125. Se a segunda importação
  lê antes de a primeira gravar e grava depois, não vê o produto criado. Ao definir os SKUs, dentro
  da transação, `apps/api/src/modulos/produtos/variacoes.service.ts:580` e `:601` escolhem um SKU
  livre com sufixo em vez de conflitar, então o índice único de SKU não segura a duplicata.
- **Probabilidade:** baixa. A tela desabilita o botão durante o envio
  (`apps/web/src/paginas/estoque/Importar.tsx:259` e `:428`), e a carga inicial é rara.
- **Impacto:** produto em dobro e estoque em dobro, corrigíveis por inventário e cadastro.
- **Correção sugerida (não aplicada, fora do escopo):** na transação da importação, um
  `pg_advisory_xact_lock` por empresa no início e a leitura dos cadastros dentro dela
  (`this.referencias(tx, ...)`). O teste `importacao.test.ts:439` já cobre o comportamento esperado;
  com o atraso artificial de E11 ele passa a ser determinístico.

Nenhum outro teste revelou falha no código de produção.

---

## 7. Segurança e performance

- Segurança: o inventário de rotas (L6) fecha a lacuna A1 com teste; o limite por IP cobre login,
  troca de senha e liberação do gerente (L4 e `rotas.test.ts:319`); `pnpm audit --prod` sem
  vulnerabilidade alta ou crítica; o workflow tem só leitura do repositório e nenhum secret.
- Performance: a suíte da API passou de cerca de 25 s para 30 s com os 22 testes novos; o E2E
  completo, 39,5 s com 6 processos locais.

---

## 8. Riscos, ressalvas e pendências

1. **[VERIFICAR]** O job `e2e` ainda não rodou no GitHub: depende do push, que o usuário autoriza.
2. Q-01 (Baixa) para o orquestrador registrar em `docs/projeto/BUGS.md` e decidir a correção.
3. O `pnpm audit` pode falhar sem mudança no código quando sair um alerta novo de dependência: é o
   comportamento desejado; nesse caso, atualizar a dependência ou registrar a exceção com motivo.
4. A tabela de rotas do `rotas.test.ts` precisa ser atualizada a cada rota nova, de propósito.
5. Fora do escopo desta tarefa: L10–L13.

## 9. Conclusão

**APTA COM RESSALVAS.** Lint, tipos, formatação, 343 testes de unidade e integração e 8 E2E passam;
cada item de 1 a 9, 11 e 12 tem teste automatizado, e os testes de concorrência, gatilhos, limite,
rotas e configuração falham quando a proteção correspondente é retirada. Ressalvas: o job E2E do CI
só será confirmado depois do push, e há um achado de gravidade baixa (Q-01) sem correção.
