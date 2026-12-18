# Registro de decisões

As decisões das Fases 0–8 (2026-12-08 a 2026-12-14) estão em `docs/arquitetura.md` §1 e §9 e não
foram copiadas para cá. A partir da adoção pelo orquestrador, as novas decisões ficam aqui; as que
mudam o sistema também são consolidadas em `docs/arquitetura.md` §9 no fechamento de cada fase.

## D001 — Adoção do projeto pelo orquestrador

- **Data:** 2026-12-16
- **Contexto:** o projeto vinha sendo conduzido numa única sessão, fase a fase, com aprovação do
  usuário em cada etapa. O usuário passou a usar as skills `orquestrador-cto`,
  `arquiteto-produto`, `engenheiro-revisor` e `qa-devops`.
- **Alternativas:** (a) começar outro produto; (b) adotar o projeto existente.
- **Decisão:** adotar a loja de capinhas e seguir com a Fase 9, pedidos de compra.
- **Motivo:** pedido do usuário.
- **Impacto:** criação de `docs/projeto/` (painel, plano, tarefas, decisões, bugs,
  rastreabilidade, releases) e de `docs/especificacao/`.
- **Aprovado por:** usuário ("adota a loja de capinhas e segue com pedidos de compra").

## D002 — Onde fica a especificação

- **Data:** 2026-12-16
- **Contexto:** a skill `arquiteto-produto` grava a especificação em `docs/especificacao/`, mas o
  sistema já tem uma especificação consolidada e atualizada em `docs/arquitetura.md`.
- **Alternativas:** (a) migrar tudo de `docs/arquitetura.md` para a estrutura de 20 seções;
  (b) manter `docs/arquitetura.md` como base e criar um arquivo por módulo novo em
  `docs/especificacao/`, consolidado em `docs/arquitetura.md` no fechamento da fase.
- **Decisão:** (b).
- **Motivo:** evita reescrever e duplicar oito fases documentadas e testadas; cada módulo novo
  ganha a especificação completa que os agentes esperam.
- **Impacto:** `docs/especificacao/README.md` aponta para `docs/arquitetura.md` como base; o
  módulo da Fase 9 fica em `docs/especificacao/pedidos-de-compra.md`. Códigos de regra seguem o
  padrão do projeto (prefixo do módulo, ex.: `PC1`), para entrar em `docs/arquitetura.md` §5 sem
  renumeração.
- **Aprovado por:** orquestrador (organização do processo, dentro da autonomia). O usuário pode
  vetar.

## D003 — Uma branch por fase, tarefas em sequência nesta fase

- **Data:** 2026-12-16
- **Contexto:** o monorepo compartilha `packages/shared` entre API e interface; tarefas paralelas
  em worktrees diferentes mexeriam nos mesmos arquivos.
- **Decisão:** a Fase 9 usa a branch `fase-9-pedidos-compra`. API e interface em sequência; só a
  matriz de cenários do QA corre em paralelo com a implementação.
- **Motivo:** evitar conflitos de merge no pacote compartilhado.
- **Aprovado por:** orquestrador (dentro da autonomia).

## D004 — Corrigir os achados da auditoria antes da Fase 9

- **Data:** 2026-12-17
- **Contexto:** a auditoria das Fases 0–8 (T008–T011) não achou nada crítico, mas abriu 7 bugs
  (4 médios, 3 baixos) e lacunas de teste, entre elas o inventário de rotas × permissões, que
  protege justamente as rotas novas da Fase 9.
- **Alternativas:** (a) seguir direto com a Fase 9 e corrigir depois; (b) corrigir antes, numa
  branch própria; (c) corrigir dentro da branch da Fase 9.
- **Decisão:** (b), branch `correcoes-auditoria` a partir da `main`: T012 (código,
  `engenheiro-revisor`) e T014 (documentação, orquestrador) em paralelo; T013 (testes,
  `qa-devops`) depois da T012. A B003 (entrada sem idempotência) fica na Fase 9.
- **Motivo:** os itens são pequenos; a especificação da Fase 9 parte da documentação corrigida; o
  merge da Fase 9 fica só com o módulo novo.
- **Impacto:** a Fase 9 começa depois do merge das correções na `main`; a branch
  `fase-9-pedidos-compra` é recriada a partir da `main` nova.
- **Aprovado por:** usuário ("pode continuar", em resposta à proposta de 2026-12-17).

## D005 — Fase de administração logo depois da Fase 9

- **Data:** 2026-12-17
- **Contexto:** a auditoria (L15) mostrou que não há telas de usuários, lojas, configurações da
  empresa e auditoria: hoje só o seed cria a empresa e o administrador, e nenhuma fase do roteiro
  cobria isso. Sem essas telas a loja não opera sozinha.
- **Alternativas:** (a) fase nova logo depois da Fase 9; (b) junto com o visual definitivo;
  (c) antes da Fase 9.
- **Decisão:** (a). A administração vira a **Fase 10** e as seguintes andam uma casa: caixa 11,
  clientes 12, kits 13, transferências 14, NFC-e 15, visual definitivo 16, colocar no ar 17.
- **Motivo:** as APIs já existem e são pequenas; a Fase 9 não depende delas; a decisão de LGPD da
  auditoria (antes de clientes) cabe na mesma fase, junto com a tela de auditoria.
- **Impacto:** renumeração do roteiro em `PLANO.md`. Os relatórios da auditoria de 2026-12-17 usam
  a numeração antiga (caixa 10 … colocar no ar 16).
- **Aprovado por:** usuário ("pode continuar", em resposta à proposta de 2026-12-17).

## D006 — Especificação de Pedidos de compra aprovada

- **Data:** 2026-12-18
- **Contexto:** T001 gerou `docs/especificacao/pedidos-de-compra.md` v0.1 com as 8 respostas de
  descoberta do usuário; o conflito entre "o vendedor recebe sem ver custo" e as regras C1 (custo
  médio) e E7 (entrada imutável) pedia uma escolha.
- **Alternativas (custo do recebimento do vendedor):** A) custo do pedido sem conferência; B) duas
  etapas, estoque só depois do gerente; C) entra na hora pelo custo combinado, marcada "custo a
  conferir", e o gerente confere ou corrige por substituição; D) vendedor digita o custo; E) tipo
  novo de movimentação "ajuste de custo".
- **Decisão:** C. Custo combinado obrigatório para enviar; pedido enviado não ganha item nem
  quantidade. Demais propostas aprovadas como estão: regra nova E11 (correção de custo por
  substituição, para qualquer entrada confirmada), exceção à E8 no recebimento, gatilho que reforça
  a E7, chave obrigatória e aviso de NF repetida em `POST entradas` (fecha o B003), permissões
  `compras.gerenciar` e `compras.receber`, falta por item, cancelamento só sem recebimento.
- **Motivo:** C é a única que atende às 8 respostas juntas sem mexer no núcleo do estoque; a
  mercadoria fica vendável na hora.
- **Impacto:** o custo médio fica provisório até a conferência; vendas desse intervalo ficam com o
  custo combinado. Mitigação: contador "custos a conferir" no menu.
- **Aprovado por:** usuário (respostas de 2026-12-18 na T002).
