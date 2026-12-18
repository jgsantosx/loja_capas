# Painel — Loja de Capinhas

_Atualizado em 2026-12-17 pelo orquestrador._

## Projeto

| Campo        | Valor                                                                                                      |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| Objetivo     | Estoque e vendas para lojas de capinhas, películas e acessórios de celular                                 |
| Versão atual | sem release; `main` em `347ceec` (Fases 0–8), CI verde                                                     |
| Fase atual   | Fase 9: especificação aprovada (T001, T002, D006); implementação espera o merge das correções da auditoria |
| Status geral | Em dia. 6 bugs corrigidos na branch; abertos B003 (Média, Fase 9) e B009 (Baixa, antes da 17)              |
| Branch       | `correcoes-auditoria`, criada da `main`; commit local dos documentos (`9a01799`), sem push                 |

## Resultado da auditoria (2026-12-17)

| Tarefa | Agente               | Veredito                                                                     | Relatório                                    |
| ------ | -------------------- | ---------------------------------------------------------------------------- | -------------------------------------------- |
| T008   | `arquiteto-produto`  | Documentação **fiel com ressalvas** (0 críticas, 5 médias, 11 baixas)        | `docs/especificacao/auditoria-2026-12-17.md` |
| T009   | `engenheiro-revisor` | Código **aprovado com ressalvas** (0 bloqueantes, 1 importante, 9 sugestões) | `docs/revisoes/main-2026-12-17.md`           |
| T010   | `qa-devops`          | **Apta com ressalvas** para seguir; **não apta** para produção (esperado)    | `docs/qa/relatorio-main-2026-12-17.md`       |

Execução confirmada pelo QA: lint e tipos sem erro, 307/307 testes, build, 7/7 E2E, `pnpm audit
--prod` sem vulnerabilidade. O orquestrador conferiu no código 12 afirmações dos três relatórios;
todas se confirmaram.

## Correções (branch `correcoes-auditoria`)

| Tarefa | Agente               | Situação                                                                                                                              |
| ------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| T012   | `engenheiro-revisor` | **Aprovada.** 8 correções, 14 testes novos; tela de Entradas conferida no navegador como vendedor e administrador                     |
| T013   | `qa-devops`          | **Aprovada** (apta com ressalvas). 22 testes novos na API e 1 E2E; travas conferidas uma a uma; job `e2e` no CI; achou o B009 (Baixa) |
| T014   | orquestrador         | **Concluída.** `docs/arquitetura.md`, README e registro do projeto em dia                                                             |

Totais: `pnpm test` 343/343 (era 307); E2E 8/8 (eram 7). Falta o commit, que depende do usuário.

## Agentes

| Agente               | Responsabilidade                  | Tarefa atual       | Status | Pendências               |
| -------------------- | --------------------------------- | ------------------ | ------ | ------------------------ |
| `arquiteto-produto`  | Especificação                     | — (T001 concluída) | livre  | especificação da Fase 10 |
| `engenheiro-revisor` | Implementação e revisão pré-merge | — (T012 aprovada)  | livre  | implementação da Fase 9  |
| `qa-devops`          | Testes, CI/CD, deploy             | — (T013 aprovada)  | livre  | QA da Fase 9             |

## Progresso

**Roteiro (pesos iguais por fase — [PREMISSA]):** 9 de 18 fases (0 a 17, com a administração,
D005) → 9 ÷ 18 = **50,0%**.

**Auditoria:** 4 tarefas · Concluído 4 → 4 ÷ 4 = **100%**.

**Correções:** 3 tarefas · Aprovado 2 (T012, T013) · Concluído 1 (T014) → 1 ÷ 3 = **33%**; as
duas aprovadas viram concluídas com o merge na `main`.

**Fase 9:** 7 tarefas · Concluído 2 (T001, T002) · Planejado 5 → 2 ÷ 7 = **28,6%**.

## Riscos

| Risco                                                                                              | Impacto | Probabilidade          | Responsável         | Mitigação                                          |
| -------------------------------------------------------------------------------------------------- | ------- | ---------------------- | ------------------- | -------------------------------------------------- |
| Não há telas de usuários, lojas, configurações e auditoria: a loja não opera sozinha               | Alto    | Certa                  | orquestrador        | Fase 10, administração (D005)                      |
| Recebimento de pedido lançado duas vezes (entrada sem idempotência, B003)                          | Alto    | Média                  | `arquiteto-produto` | Requisito obrigatório da especificação da Fase 9   |
| Dados pessoais copiados para a auditoria, que nunca apaga (fornecedores hoje, clientes na Fase 12) | Alto    | Certa                  | `arquiteto-produto` | Decisão de LGPD na Fase 10                         |
| Regressão de interface entrar na `main` com CI verde (E2E fora do CI)                              | Médio   | Baixa                  | `qa-devops`         | Job `e2e` no CI (T013); comprovar no primeiro push |
| Rota nova sem permissão passar despercebida                                                        | Médio   | Baixa                  | `qa-devops`         | `rotas.test.ts` (T013): a Fase 9 atualiza a tabela |
| Produção sem backup, sem usuário de banco restrito                                                 | Alto    | Certa se publicar hoje | `qa-devops`         | Checklist da Fase 17 (PLANO.md)                    |

## Próximas ações

| Tarefa           | Responsável          | Prioridade | Dependência               | Paralelo? |
| ---------------- | -------------------- | ---------- | ------------------------- | --------- |
| commit + push    | usuário aprova       | P1         | correções aprovadas       | —         |
| merge na `main`  | usuário aprova       | P1         | CI verde, com o job `e2e` | —         |
| T003 API e banco | `engenheiro-revisor` | P1         | branch da Fase 9 recriada | QA-1      |
| T005 QA-1 matriz | `qa-devops`          | P1         | T002                      | com T003  |
| T004 interface   | `engenheiro-revisor` | P1         | T003                      | —         |

## Decisões necessárias

1. LGPD na auditoria (mascarar dados pessoais, prazo de guarda, gerente ver todas as lojas):
   entra na Fase 10 (administração).
2. Versionamento `v0.8.0` (pendente desde 2026-12-16; pode esperar).

Decididas em 2026-12-17: correções antes da Fase 9 (D004); administração como Fase 10 (D005).

Lembrete: antes das Fases 16 (visual definitivo) e 17 (colocar no ar), perguntar ao usuário qual
impressora e qual papel de etiqueta a loja usa.
