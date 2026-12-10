# Imagem de produção: API + interface (servida pela própria API). Construir na raiz do repositório:
#   docker build -f apps/api/Dockerfile -t loja-api .
# Antes de subir uma versão nova: docker run --rm -e DATABASE_URL=... loja-api node dist/db/migrar.js

FROM node:24-alpine AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/web apps/web
RUN pnpm --filter @loja/shared build \
 && pnpm --filter @loja/api build \
 && pnpm --filter @loja/web build \
 && pnpm --filter @loja/api deploy --prod --legacy /saida

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /saida ./
COPY --from=build --chown=node:node /repo/apps/web/dist ./web
ENV WEB_DIST=/app/web
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
