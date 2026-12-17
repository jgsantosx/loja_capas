# Painel — Loja de Capinhas

_Atualizado em 2026-12-17 pelo orquestrador._

## Projeto

| Campo        | Valor                                                                          |
| ------------ | ------------------------------------------------------------------------------ |
| Objetivo     | Estoque e vendas para lojas de capinhas, películas e acessórios de celular     |
| Versão atual | sem release; `main` em `347ceec` (Fases 0–8), CI verde                         |
| Fase atual   | Correções da auditoria (T012–T014), antes da Fase 9                            |
| Status geral | Em dia. 7 bugs abertos (4 Médios, 3 Baixos), nenhum crítico; nada bloqueado    |
| Branch       | `correcoes-auditoria`, criada da `main`; commit local dos documentos, sem push |

## Resultado da auditoria (2026-12-17)

| Tarefa | Agente               | Veredito                                                                     | Relatório                                    |
| ------ | -------------------- | ---------------------------------------------------------------------------- | -------------------------------------------- |
| T008   | `arquiteto-produto`  | Documentação **fiel com ressalvas** (0 críticas, 5 médias, 11 baixas)        | `docs/especificacao/auditoria-2026-12-17.md` |
| T009   | `engenheiro-revisor` | Código **aprovado com ressalvas** (0 bloqueantes, 1 importante, 9 sugestões) | `docs/revisoes/main-2026-12-17.md`           |
| T010   | `qa-devops`          | **Apta com ressalvas** para seguir; **não apta** para produção (esperado)    | `docs/qa/relatorio-main-2026-12-17.md`       |

Execução confirmada pelo QA: lint e tipos sem erro, 307/307 testes, build, 7/7 E2E, `pnpm audit
--prod` sem vulnerabilidade. O orquestrador conferiu no código 12 afirmações dos três relatórios;
todas se confirmaram.

## Agentes

| Agente               | Responsabilidade                  | Tarefa atual       | Status       | Pendências                |
| -------------------- | --------------------------------- | ------------------ | ------------ | ------------------------- |
| `arquiteto-produto`  | Especificação                     | — (T008 concluída) | livre        | T001 depois das correções |
| `engenheiro-revisor` | Implementação e revisão pré-merge | T012               | em andamento | revisão do orquestrador   |
| `qa-devops`          | Testes, CI/CD, deploy             | — (T010 concluída) | livre        | T013, depois da T012      |

## Progresso

**Roteiro (pesos iguais por fase — [PREMISSA]):** 9 de 18 fases (0 a 17, com a administração,
D005) → 9 ÷ 18 = **50,0%**.

**Auditoria:** 4 tarefas · Concluído 4 → 4 ÷ 4 = **100%**.

**Correções:** 3 tarefas · Em andamento 2 (T012, T014) · Planejado 1 (T013) · Concluído 0 → **0%**.

**Fase 9:** 7 tarefas · Planejado 7 → **0%**.

## Riscos

| Risco                                                                                              | Impacto | Probabilidade          | Responsável         | Mitigação                                               |
| -------------------------------------------------------------------------------------------------- | ------- | ---------------------- | ------------------- | ------------------------------------------------------- |
| Não há telas de usuários, lojas, configurações e auditoria: a loja não opera sozinha               | Alto    | Certa                  | orquestrador        | Fase 10, administração (D005)                           |
| Recebimento de pedido lançado duas vezes (entrada sem idempotência, B003)                          | Alto    | Média                  | `arquiteto-produto` | Requisito obrigatório da especificação da Fase 9        |
| Dados pessoais copiados para a auditoria, que nunca apaga (fornecedores hoje, clientes na Fase 12) | Alto    | Certa                  | `arquiteto-produto` | Decisão de LGPD na Fase 10                              |
| Regressão de interface entrar na `main` com CI verde (E2E fora do CI)                              | Médio   | Média                  | `qa-devops`         | T013 põe o E2E no CI                                    |
| Rota nova sem permissão passar despercebida                                                        | Médio   | Baixa                  | `qa-devops`         | T013: teste que percorre todas as rotas contra a matriz |
| Produção sem backup, sem usuário de banco restrito, com `/api/docs` aberto                         | Alto    | Certa se publicar hoje | `qa-devops`         | Checklist da Fase 17 (PLANO.md)                         |

## Próximas ações

| Tarefa | Responsável          | Prioridade | Dependência         | Paralelo? |
| ------ | -------------------- | ---------- | ------------------- | --------- |
| T012   | `engenheiro-revisor` | P1         | —                   | com T014  |
| T014   | orquestrador         | P2         | —                   | com T012  |
| T013   | `qa-devops`          | P1         | T012 aprovada       | —         |
| merge  | usuário              | P1         | T012–T014           | —         |
| T001   | `arquiteto-produto`  | P1         | correções na `main` | —         |

## Decisões necessárias

1. LGPD na auditoria (mascarar dados pessoais, prazo de guarda, gerente ver todas as lojas):
   entra na Fase 10 (administração).
2. Versionamento `v0.8.0` (pendente desde 2026-12-16; pode esperar).

Decididas em 2026-12-17: correções antes da Fase 9 (D004); administração como Fase 10 (D005).

Lembrete: antes das Fases 16 (visual definitivo) e 17 (colocar no ar), perguntar ao usuário qual
impressora e qual papel de etiqueta a loja usa.
