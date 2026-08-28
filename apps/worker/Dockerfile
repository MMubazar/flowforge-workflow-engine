# syntax=docker/dockerfile:1

###############################################################################
# FlowForge worker
#
# Differs from the API image in one important way: `isolated-vm` is a native
# addon, so this image needs a C++ toolchain at build time (python3, make, g++)
# and none of it at runtime. Keeping that in a discarded stage is the whole
# reason this is multi-stage rather than a copy of the API Dockerfile.
#
# Build from the repository root:
#   docker build -f apps/worker/Dockerfile -t flowforge-worker .
###############################################################################

FROM node:20-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate
RUN apk add --no-cache openssl
WORKDIR /repo

###############################################################################
# Dependencies — with the toolchain isolated-vm needs to compile.
###############################################################################
FROM base AS deps
RUN apk add --no-cache python3 make g++ linux-headers
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
# Scripts run here on purpose: this is where isolated-vm is built.
RUN pnpm install --frozen-lockfile --filter @repo/worker...

###############################################################################
# Build
###############################################################################
FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/worker apps/worker

# The worker imports the API's compiled worker runtime, so the API is built too.
RUN pnpm --filter @repo/shared build \
  && pnpm --filter @repo/api db:generate \
  && pnpm --filter @repo/api build \
  && pnpm --filter @repo/worker build

RUN pnpm deploy --filter @repo/worker --prod --legacy /out

###############################################################################
# Runtime — no compiler, only the prebuilt addon.
###############################################################################
FROM base AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY --from=build /out ./
COPY --from=build /repo/apps/api/prisma ./prisma

USER node

# There is no port to probe, so liveness is "can this process still load the
# sandbox and reach Redis" — the worker exits non-zero if either breaks, and the
# orchestrator's restart policy is the real health mechanism here.
CMD ["node", "dist/main.js"]
