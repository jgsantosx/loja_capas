# Loja de Capinhas — Sistema de Estoque

Gestão de estoque para lojas de capinhas, películas e acessórios de celular.
Arquitetura, modelo de dados, regras de negócio e fases: [docs/arquitetura.md](docs/arquitetura.md).

**Status:** Fases 0 (Fundação), 1 (Cadastros base), 2 (Produtos e interface), 3 (Estoque),
4 (Vendas), 5 (Reposição), 6 (Relatórios), 7 (Trocas e devoluções) e 8 (Etiquetas) concluídas:
login, perfis, empresa/lojas, usuários, auditoria, catálogo de aparelhos, cadastros, fornecedores,
produtos com variações (SKU) e gerador de grade, códigos de barras, consulta do catálogo com saldo
da loja, entradas, saídas, inventário, extrato, conferência, importação de planilha (Excel/CSV)
para a carga inicial, caixa com descontos e vários pagamentos, cancelamento de venda, autorização
do gerente, histórico com fechamento do dia, painel de reposição com sugestão de compra e lista
por fornecedor, mínimo/máximo em massa, relatórios (resumo, vendas por período, ranking de
produtos, estoque parado por aparelho, entradas e saídas) com filtros e planilha, trocas e
devoluções com vale-troca, devolução em dinheiro e reflexo no estoque, no fechamento e nos
relatórios, e etiquetas com preço e código de barras (rolo de impressora térmica ou folha A4),
lista vinda da entrada ou do produto e pendentes por mudança de preço.

## Requisitos

- Node 24 (`nvm use` lê o `.nvmrc`)
- pnpm via Corepack (`corepack enable pnpm`)
- Docker (banco de desenvolvimento e testes)

## Primeiros passos

```bash
nvm use
corepack enable pnpm
pnpm install
cp .env.example .env      # ajuste SEED_ADMIN_SENHA
pnpm db:up                # PostgreSQL 18 em Docker, porta 5433
pnpm build
pnpm db:migrate
pnpm db:seed              # cria a primeira empresa, loja e o administrador
pnpm dev                  # interface em http://localhost:5173 e API na porta 3000
```

Entre na interface com o e-mail e a senha do administrador definidos no `.env` (`SEED_ADMIN_*`).
Documentação interativa da API: <http://localhost:3000/api/docs>.
Faça `POST /api/v1/auth/login` por lá: o cookie de sessão fica no navegador e vale para as demais rotas.

## Comandos

| Comando                          | O que faz                                                                                                                                                |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                      | Testes do pacote compartilhado, da interface e da API (a API sobe um PostgreSQL 18 descartável via Testcontainers)                                       |
| `pnpm e2e`                       | Testes de ponta a ponta no Google Chrome; precisam do `pnpm dev` rodando e do banco com seed. No CI, rodam no job `e2e` com Chromium e banco descartável |
| `pnpm dev:api` / `pnpm dev:web`  | Só a API / só a interface                                                                                                                                |
| `pnpm lint` / `pnpm format`      | ESLint / Prettier                                                                                                                                        |
| `pnpm typecheck`                 | Checagem de tipos de todo o monorepo                                                                                                                     |
| `pnpm build`                     | Compila `packages/shared`, `apps/api` e `apps/web`                                                                                                       |
| `pnpm db:generate --name <nome>` | Gera migração SQL a partir de mudanças no schema (`apps/api/src/db/schema`)                                                                              |
| `pnpm db:migrate`                | Aplica migrações pendentes (usa `DATABASE_URL` do `.env`)                                                                                                |
| `pnpm db:up` / `pnpm db:down`    | Sobe / derruba o banco de desenvolvimento                                                                                                                |

Cada execução do `pnpm e2e` faz alguns logins; como o login é limitado a 10 tentativas por minuto
por IP (`LOGIN_LIMITE_POR_MINUTO`), espere um minuto entre execuções seguidas.

Para rodar os testes contra um PostgreSQL já existente em vez do Testcontainers:
`TEST_DATABASE_URL=postgres://loja:loja@localhost:5433/postgres pnpm test`.

## Estrutura

```
apps/api           API NestJS (ESM)
  src/comum        erros, validação Zod → OpenAPI, contexto da requisição
  src/db           schema Drizzle, conexão, migrador
  src/modulos      auth, usuarios, organizacao, auditoria, aparelhos, cadastros, fornecedores, produtos,
                   estoque (saldos, entradas, saídas, inventário, importação), vendas (com trocas e
                   devoluções), reposição, relatórios, etiquetas
  drizzle/         migrações SQL versionadas
  test/            testes de integração (HTTP + banco real)
apps/web           interface React + Mantine (Vite)
  src/paginas      telas; src/componentes peças reutilizadas; src/api chamadas à API
  e2e/             testes de ponta a ponta (Playwright)
packages/shared    schemas Zod, tipos, permissões, preços, SKU, validação de CPF/CNPJ (API e interface)
docs/              arquitetura e decisões; projeto/ (painel, plano, tarefas), auditorias e relatórios
```

## Produção

```bash
docker build -f apps/api/Dockerfile -t loja-api .        # API + interface na mesma imagem
docker run --rm -e DATABASE_URL=... loja-api node dist/db/migrar.js   # antes de cada versão nova
docker run -e DATABASE_URL=... -e COOKIE_SEGURO=true -e CONFIAR_PROXY=true -p 127.0.0.1:3000:3000 loja-api
```

A interface fica em `/` e a API em `/api/v1`, no mesmo endereço.
Variáveis: ver `.env.example`. Em produção, `COOKIE_SEGURO=true` é obrigatório (HTTPS).

- `CONFIAR_PROXY=true` só quando o **único** caminho até a API é o proxy HTTPS. Por isso a porta
  fica presa em `127.0.0.1` (o proxy roda na mesma máquina) ou numa rede interna do Docker, sem
  publicar. Com a porta aberta para fora, qualquer um manda um `X-Forwarded-For` inventado e
  escapa do limite de tentativas de login.
- A documentação da API (`/api/docs`) fica desligada por padrão em produção; para ligar,
  `DOCS_HABILITADA=true`.
- `LOGIN_LIMITE_POR_MINUTO` vale para o login, a troca de senha e a liberação do gerente, cada
  um com contador próprio. `DATABASE_POOL_MAX` (padrão 10) limita as conexões de cada instância
  com o banco.
- O roteiro completo de publicação (backup, usuário do banco, HTTPS, monitoramento) é a Fase 17,
  em `docs/projeto/PLANO.md`.
