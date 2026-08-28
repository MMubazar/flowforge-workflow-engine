# syntax=docker/dockerfile:1

###############################################################################
# FlowForge API
#
# Multi-stage, and pnpm-workspace aware: the build needs the whole monorepo (the
# API imports @repo/shared from source), the runtime needs only this app plus its
# production dependencies. `pnpm deploy` does that pruning for us.
#
# Build from the repository root:
#   docker build -f apps/api/Dockerfile -t flowforge-api .
###############################################################################

FROM node:20-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
# OpenSSL is required by Prisma's query engine on Alpine.
RUN apk add --no-cache openssl
WORKDIR /repo

###############################################################################
# Dependencies — cached independently of source changes.
###############################################################################
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
# `--ignore-scripts` keeps the worker's isolated-vm native build out of the API image.
RUN pnpm install --frozen-lockfile --filter @repo/api... --ignore-scripts

###############################################################################
# Build — shared first, then the API, then prune to a deployable tree.
###############################################################################
FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api

RUN pnpm --filter @repo/shared build \
  && pnpm --filter @repo/api db:generate \
  && pnpm --filter @repo/api build

# Produces a self-contained /out with node_modules resolved for production only.
RUN pnpm deploy --filter @repo/api --prod --legacy /out

###############################################################################
# Runtime
###############################################################################
FROM base AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /out ./
# Migrations and the Prisma schema travel with the image so the same tag can run
# `prisma migrate deploy` (see the `migrate` service in docker-compose.prod.yml).
COPY --from=build /repo/apps/api/prisma ./prisma

USER node
EXPOSE 4000

# The API answers /health with database and queue reachability, which is exactly
# what an orchestrator should be gating traffic on.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/main.js"]
