# Production image for the API. Local development does not use this;
# run `pnpm dev` with the compose files in apps/api/docker/.
#
# Build from the repo root, because the API depends on packages/shared:
#   docker build -f apps/api/Dockerfile -t ordering-api .

# ---- Stage 1: build ----
FROM node:22-bookworm-slim AS build

# pnpm version comes from "packageManager" in the root package.json.
RUN corepack enable

WORKDIR /app

# Manifests first, so the install layer is reused when only source changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "api..."

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @repo/shared run build \
  && pnpm --filter api run build:app

# A standalone folder with the API's production dependencies, @repo/shared
# included as a real package rather than a workspace link.
RUN pnpm --filter api deploy --prod --legacy /out

# ---- Stage 2: runtime ----
FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

# Only what runs: the manifest, production dependencies, and compiled output.
COPY --from=build --chown=node:node /out/package.json ./
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /app/apps/api/dist ./dist

USER node
EXPOSE 3001
CMD ["node", "dist/server.js"]
