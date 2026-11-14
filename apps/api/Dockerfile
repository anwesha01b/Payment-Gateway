# Production image for the PayGate API.
# Build from the repository root:  docker build -f apps/api/Dockerfile -t paygate-api .

FROM node:24-alpine AS build
RUN npm install --global pnpm@12.18.0
WORKDIR /repo

# Dependency manifests first, so this slow layer is reused until they change.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/sdk-node/package.json packages/sdk-node/
COPY apps/api/package.json apps/api/prisma.config.ts apps/api/
# The API's install step generates the database client, which needs the schema.
COPY apps/api/prisma apps/api/prisma
RUN pnpm install --frozen-lockfile --filter @paygate/api...

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @paygate/shared build && pnpm --filter @paygate/api build


FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /repo
# Development dependencies stay in the image because one of them, the Prisma
# CLI, applies database migrations when the container starts.
COPY --from=build --chown=node:node /repo /repo

WORKDIR /repo/apps/api
# Never run as root.
USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

# Migrations take a database lock, so several instances starting together is safe.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && exec node dist/main"]
