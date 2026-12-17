# Rastreabilidade

**Requisito → Regra de negócio → Funcionalidade → Implementação → Teste → Resultado**

## Fases 0–8 (antes da adoção)

Não há matriz por requisito para as fases já entregues: as regras estão em
`docs/arquitetura.md` §5 e os testes de cada fase estão descritos em §10. Resultado da última
execução completa, em 2026-12-14 no commit `347ceec`: 93 testes do pacote compartilhado, 13 da
interface, 201 da API e 7 de ponta a ponta, todos passando; CI da `main` verde.

| Grupo de regras           | Fase | Testes (onde)                                                                                                | Resultado |
| ------------------------- | ---- | ------------------------------------------------------------------------------------------------------------ | --------- |
| A1–A8 Acesso e segurança  | 0    | `apps/api/test/` (auth, sessões, usuários, lojas)                                                            | Passou    |
| K1–K5 Catálogo            | 1–2  | `apps/api/test/`, `apps/web/e2e/catalogo.spec.ts`                                                            | Passou    |
| E\* Estoque               | 3    | `apps/api/test/`, `apps/web/e2e/estoque.spec.ts`                                                             | Passou    |
| V1–V7 Vendas              | 4    | `apps/api/test/`, `apps/web/e2e/vendas.spec.ts`                                                              | Passou    |
| R1–R4 Reposição           | 5    | `packages/shared/src/reposicao.test.ts`, `apps/web/e2e/reposicao.spec.ts`                                    | Passou    |
| Relatórios                | 6    | `apps/api/test/`, `apps/web/e2e/relatorios.spec.ts`                                                          | Passou    |
| D1–D8 Trocas e devoluções | 7    | `apps/api/test/`, `apps/web/e2e/devolucoes.spec.ts`                                                          | Passou    |
| ET1–ET6 Etiquetas         | 8    | `packages/shared/src/etiquetas.test.ts`, `apps/api/test/etiquetas.test.ts`, `apps/web/e2e/etiquetas.spec.ts` | Passou    |

**Lacuna:** a ligação fina regra → caso de teste das Fases 0–8 não está escrita. Não virou tarefa:
os testes existem e passam, e o custo de documentar retroativamente não se paga agora.

## Fase 9 — Pedidos de compra

Preenchida a partir da especificação (T001) e atualizada a cada entrega.

| Requisito | Regra | Funcionalidade | Implementação | Teste (CT) | Resultado |
| --------- | ----- | -------------- | ------------- | ---------- | --------- |
| —         | —     | —              | —             | —          | —         |
