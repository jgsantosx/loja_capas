# Plano do projeto — Loja de Capinhas

Projeto adotado pelo orquestrador em 2026-12-16 (decisão D001). A arquitetura consolidada, o
modelo de dados, as regras de negócio e o histórico de decisões das Fases 0–8 estão em
[`docs/arquitetura.md`](../arquitetura.md), que continua sendo a fonte de verdade do sistema
(D002). Este plano organiza o que falta.

## Objetivo

Sistema de gestão de estoque e vendas para lojas de capinhas, películas e acessórios de celular:
catálogo por aparelho, estoque por loja, caixa, trocas, reposição, relatórios e etiquetas, com
várias lojas por empresa.

## Escopo

- **Entregue (Fases 0–8):** fundação, cadastros, produtos e variações, estoque, vendas,
  reposição, relatórios, trocas e devoluções, etiquetas. Detalhes em `docs/arquitetura.md` §10.
- **A fazer, na ordem decidida pelo usuário em 2026-12-14:** pedidos de compra, caixa, clientes,
  kits, transferências entre lojas, NFC-e, visual definitivo e, por último, colocar no ar. Em
  2026-12-17 entrou a administração logo depois dos pedidos de compra (D005).
- **Fora do escopo atual:** financeiro (contas a pagar/receber), modo offline, aplicativo nativo.

## Fases

| Fase | Módulo                      | Status       | Pronta quando                                                         |
| ---- | --------------------------- | ------------ | --------------------------------------------------------------------- |
| 0    | Fundação                    | Concluído    | ver `docs/arquitetura.md` §7                                          |
| 1    | Cadastros base              | Concluído    | idem                                                                  |
| 2    | Produtos e interface        | Concluído    | idem                                                                  |
| 3    | Estoque                     | Concluído    | idem                                                                  |
| 4    | Vendas                      | Concluído    | idem                                                                  |
| 5    | Reposição                   | Concluído    | idem                                                                  |
| 6    | Relatórios                  | Concluído    | idem                                                                  |
| 7    | Trocas e devoluções         | Concluído    | idem                                                                  |
| 8    | Etiquetas                   | Concluído    | idem                                                                  |
| 9    | Pedidos de compra           | Em andamento | critérios definidos na especificação (T001), aprovados pelo usuário   |
| 10   | Administração               | Planejado    | usuários, lojas, configurações da empresa e auditoria por tela (D005) |
| 11   | Caixa (abertura/fechamento) | Planejado    | a definir                                                             |
| 12   | Clientes                    | Planejado    | a definir                                                             |
| 13   | Kits                        | Planejado    | a definir                                                             |
| 14   | Transferências entre lojas  | Planejado    | a definir                                                             |
| 15   | NFC-e                       | Planejado    | a definir                                                             |
| 16   | Visual definitivo           | Planejado    | a definir                                                             |
| 17   | Colocar no ar               | Planejado    | a definir; o usuário executa os passos no servidor com um roteiro     |

Antes da Fase 9 entra o lote de correções da auditoria (T012–T014, D004), na branch
`correcoes-auditoria`.

Lembrete combinado com o usuário: antes das Fases 16 e 17, perguntar qual impressora e qual papel
de etiqueta a loja usa, para afinar os modelos prontos da Fase 8.

### Achados da auditoria de 2026-12-17 que afetam o roteiro

Os relatórios da auditoria usam a numeração antiga (caixa 10 … colocar no ar 16). Abaixo, a nova.

- **Fase 10 (administração):** telas de usuários, lojas, configurações da empresa e auditoria
  (L15); decidir a LGPD da auditoria (mascarar dados pessoais, prazo de guarda, gerente ver todas
  as lojas), que precisa estar resolvida antes da Fase 12.
- **Fase 11 (caixa):** gravar a sessão de caixa na criação da venda (a venda só muda para
  cancelada); prazo de cancelamento; devolução em dinheiro ligada ao caixa.
- **Fase 12 (clientes):** a LGPD da auditoria já decidida na Fase 10; e-mail de usuário é único
  no sistema inteiro.
- **Fase 13 (kits):** hoje há uma linha por item na venda e no movimento.
- **Fase 14 (transferências):** tipos de movimentação fechados no banco, travas de uma loja só,
  fuso por empresa.
- **Fase 15 (NFC-e):** não há modelo fiscal (só NCM); o código interno "20…" não serve na nota.
- **Fase 17 (colocar no ar), itens obrigatórios:** backup automático com restauração testada;
  usuário de banco sem superusuário nem dono das tabelas; `/api/docs` desligado; HTTPS;
  migrações compatíveis com a versão anterior e imagens com tag; monitoramento e alertas; limite
  de corpo por rota (S4); `CONFIAR_PROXY` só atrás de proxy (S3); gatilhos para entradas, saídas
  e inventários finalizados (S8); índice `movimentacoes (loja_id, ocorrido_em)` se o `EXPLAIN`
  dos relatórios pedir. Detalhes em `docs/qa/relatorio-main-2026-12-17.md`.

## Fluxo de cada fase

1. **Especificação** (`arquiteto-produto`): `docs/especificacao/<modulo>.md`.
2. **Revisão do orquestrador e aprovação do usuário.** Sem aprovação, não há desenvolvimento.
3. **Implementação** (`engenheiro-revisor`): API, banco e testes; depois a interface.
4. **Qualidade** (`qa-devops`): matriz de cenários, E2E, relatório em `docs/qa/`.
5. **Revisão pré-merge** (`engenheiro-revisor`, modo revisar): relatório em `docs/revisoes/`.
6. **Fechamento** (orquestrador): consolida regras, modelo e status em `docs/arquitetura.md`,
   atualiza README e painel, pede ao usuário aprovação para commit, push e merge.

Uma branch por fase (`fase-N-nome`). Commit, push e merge só com o pedido do usuário.

## Cronograma

Sem prazo definido pelo usuário. Referência real: as Fases 3 a 8 levaram cerca de um dia cada
(datas em `docs/arquitetura.md` §10). Não há estimativa para as próximas antes da especificação.

## Riscos

Os riscos do sistema estão em `docs/arquitetura.md` §8. Os riscos do andamento ficam no
[PAINEL](PAINEL.md).
