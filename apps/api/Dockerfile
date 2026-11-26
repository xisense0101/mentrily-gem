FROM node:22-slim AS base
RUN corepack enable
WORKDIR /app

COPY pnpm-workspace.yaml package.json turbo.json tsconfig.base.json ./
COPY packages/contracts/package.json ./packages/contracts/
COPY apps/api/package.json ./apps/api/
RUN pnpm install --filter @mentrily/api... --frozen-lockfile || pnpm install --filter @mentrily/api...

COPY packages/contracts ./packages/contracts
COPY apps/api ./apps/api
RUN pnpm --filter @mentrily/api... build

WORKDIR /app/apps/api
EXPOSE 4000
CMD ["node", "--import", "dd-trace/initialize.mjs", "dist/main.js"]
