# Loja de Capinhas — Sistema de Estoque

Gestão de estoque para lojas de capinhas, películas e acessórios de celular.
Arquitetura, modelo de dados, regras de negócio e fases: [docs/arquitetura.md](docs/arquitetura.md).

**Status:** Fases 0 (Fundação) e 1 (Cadastros base) concluídas: login, perfis, empresa/lojas,
usuários, auditoria, catálogo de aparelhos, categorias/tipos, marcas, cores, materiais e fornecedores.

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
pnpm dev                  # API em http://localhost:3000 (recarrega ao salvar)
```

Documentação interativa da API: <http://localhost:3000/api/docs>.
Faça `POST /api/v1/auth/login` por lá: o cookie de sessão fica no navegador e vale para as demais rotas.

## Comandos

| Comando                          | O que faz                                                                                      |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `pnpm test`                      | Testes do pacote compartilhado e da API (sobe um PostgreSQL 18 descartável via Testcontainers) |
| `pnpm lint` / `pnpm format`      | ESLint / Prettier                                                                              |
| `pnpm typecheck`                 | Checagem de tipos de todo o monorepo                                                           |
| `pnpm build`                     | Compila `packages/shared` e `apps/api`                                                         |
| `pnpm db:generate --name <nome>` | Gera migração SQL a partir de mudanças no schema (`apps/api/src/db/schema`)                    |
| `pnpm db:migrate`                | Aplica migrações pendentes (usa `DATABASE_URL` do `.env`)                                      |
| `pnpm db:up` / `pnpm db:down`    | Sobe / derruba o banco de desenvolvimento                                                      |

Para rodar os testes contra um PostgreSQL já existente em vez do Testcontainers:
`TEST_DATABASE_URL=postgres://loja:loja@localhost:5433/postgres pnpm test`.

## Estrutura

```
apps/api           API NestJS (ESM)
  src/comum        erros, validação Zod → OpenAPI, contexto da requisição
  src/db           schema Drizzle, conexão, migrador
  src/modulos      auth, usuarios, organizacao (empresa/lojas), auditoria, saude
  drizzle/         migrações SQL versionadas
  test/            testes de integração (HTTP + banco real)
packages/shared    schemas Zod, tipos, permissões, validação de CPF/CNPJ (usados pela API e pela futura interface)
docs/              arquitetura e decisões
```

## Produção

```bash
docker build -f apps/api/Dockerfile -t loja-api .
docker run --rm -e DATABASE_URL=... loja-api node dist/db/migrar.js   # antes de cada versão nova
docker run -e DATABASE_URL=... -e COOKIE_SEGURO=true -e CONFIAR_PROXY=true -p 3000:3000 loja-api
```

Variáveis: ver `.env.example`. Em produção, `COOKIE_SEGURO=true` é obrigatório (HTTPS).
