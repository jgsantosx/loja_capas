# Tarefas

Status: Planejado · Em andamento · Bloqueado · Em revisão · Reprovado · Aprovado · Concluído.
Prioridade: P0 bloqueador · P1 alta · P2 normal · P3 baixa.

As Fases 0–8 foram entregues antes da adoção (D001) e não têm tarefas aqui; o registro delas está
em `docs/arquitetura.md` §10.

## Auditoria do projeto atual (Fases 0–8)

Pedida pelo usuário em 2026-12-17 antes de seguir com a Fase 9. Achados críticos viram tarefas P0
e passam na frente da Fase 9.

| ID   | Tarefa                                               | Responsável          | Prioridade | Depende de       | Paralelo?       | Status    |
| ---- | ---------------------------------------------------- | -------------------- | ---------- | ---------------- | --------------- | --------- |
| T008 | Documentação × sistema real                          | `arquiteto-produto`  | P1         | —                | com T009 e T010 | Concluído |
| T009 | Revisão de código e segurança da `main`              | `engenheiro-revisor` | P1         | —                | com T008 e T010 | Concluído |
| T010 | Testes, CI e prontidão para produção                 | `qa-devops`          | P1         | —                | com T008 e T009 | Concluído |
| T011 | Consolidação dos achados, bugs e tarefas de correção | orquestrador         | P1         | T008, T009, T010 | —               | Concluído |

### Correções da auditoria (branch `correcoes-auditoria`)

Nenhum achado crítico. O usuário aprovou corrigir antes de começar a Fase 9 (D004), numa branch
própria criada a partir da `main`. A B003 fica na Fase 9, porque muda junto com o recebimento de
pedidos.

| ID   | Tarefa                                                                                                                                                                                | Responsável          | Prioridade | Depende de | Paralelo? | Status       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ---------- | ---------- | --------- | ------------ |
| T012 | Corrigir B002, B004, B005, B006, B007, B008; documentação da API desligada por padrão em produção (S1); `DATABASE_POOL_MAX` no `.env.example`                                         | `engenheiro-revisor` | P1         | aprovação  | com T014  | Em andamento |
| T013 | Testes que faltam: L2, L3, L4, L5, L6 (todas as rotas × matriz de permissões), cancelamento duplo ao mesmo tempo, gatilhos de devolução e vale, validação do ambiente; E2E no CI (L1) | `qa-devops`          | P1         | T012       | —         | Planejado    |
| T014 | Documentação: AUD-03, AUD-04, AUD-06, AUD-11, AUD-12, §8 (idempotência só em vendas e devoluções), README (`CONFIAR_PROXY`, S3)                                                       | orquestrador         | P2         | aprovação  | com T012  | Em andamento |

## Fase 9 — Pedidos de compra (branch `fase-9-pedidos-compra`)

A branch `fase-9-pedidos-compra` existente está no mesmo commit da `main` antiga (`347ceec`) e
será recriada a partir da `main` depois do merge das correções.

| ID   | Tarefa                                                          | Responsável            | Prioridade | Depende de                     | Paralelo?              | Status                           |
| ---- | --------------------------------------------------------------- | ---------------------- | ---------- | ------------------------------ | ---------------------- | -------------------------------- |
| T001 | Especificação do módulo                                         | `arquiteto-produto`    | P1         | T012–T014                      | —                      | Planejado (depois das correções) |
| T002 | Revisão da especificação e aprovação do usuário                 | orquestrador + usuário | P1         | T001                           | —                      | Planejado                        |
| T003 | API e banco: tabelas, migrações, regras, rotas, testes          | `engenheiro-revisor`   | P1         | T002                           | com T005 (só a matriz) | Planejado                        |
| T004 | Interface: telas, atalho da reposição, recebimento pela entrada | `engenheiro-revisor`   | P1         | T003                           | com T005 (só a matriz) | Planejado                        |
| T005 | QA: matriz de cenários, E2E, relatório em `docs/qa/`            | `qa-devops`            | P1         | T002 (matriz), T004 (execução) | matriz com T003/T004   | Planejado                        |
| T006 | Revisão pré-merge da branch                                     | `engenheiro-revisor`   | P1         | T005                           | —                      | Planejado                        |
| T007 | Fechamento: `docs/arquitetura.md`, README, painel, release      | orquestrador           | P2         | T006                           | —                      | Planejado                        |

Os pacotes de T003 a T006 são escritos quando a especificação for aprovada, com os códigos
RF/PC e os endpoints definidos nela.
