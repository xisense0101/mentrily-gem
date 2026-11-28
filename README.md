# Mentrily Gem (`mentrily-gem`)

Enterprise greenfield rebuild of Mentrily built from scratch in a pnpm + Turborepo monorepo.

## Workspace Layout
- `apps/web` — Next.js 16.4 + React 19.3 + Tailwind v4 OKLCH Mentori design system (`@base-ui/react`, `cmdk`, `driver.js`, `TipTap v3`, `@xyflow/react`, `@dnd-kit/react`, `@excalidraw/excalidraw`, `@skilliq/proctoring-sdk`, PostHog proxy-aware client)
- `apps/api` — NestJS 11 + Fastify 5 + Zod v4 (`nestjs-zod`) + OpenAPI 3.1 + Scalar (`/docs`) + Streamable HTTP Remote MCP (`/mcp`, RFC 9728 metadata) + `OnlineCompiler.io` / `Judge0` strategy execution + `LabProvider` + `ProctoringPolicyService` + `Vercel AI SDK v7` Blueprint Studio + Spotify Confidence OpenFeature + Sentry v11 + Datadog `dd-trace` + Svix/Linear/Notion/Discord/Kombo integrations
- `services/proctoring-ws` — Go 1.22 high-concurrency WebSocket gateway (`/proctoring`) with HS256 JWT verification & per-socket rate limiting
- `edge/cloudflare-ingest-worker` — Cloudflare Worker reverse proxy for PostHog (`/m-events`) + Cloudflare for SaaS custom-hostname KV routing
- `packages/contracts` — Shared Zod v4 schemas and cross-service TypeScript domain types (`@mentrily/contracts`)
- `supabase/` — Hardened multi-tenant RLS migrations (`initPlan` + `FOR UPDATE` seat locks + 9 unit types + tiered proctoring + transactional outbox) + isolated PostgreSQL test harness

## Verification Commands
```bash
pnpm install
pnpm test:db
pnpm test:go
pnpm build
pnpm typecheck
pnpm test
```

## Local setup

1. Copy `.env.example` to `.env` and fill the Supabase, API, PostHog, LiveKit, Groq, and optional provider credentials. Never commit `.env` or service credentials.
2. Install dependencies with `pnpm install`.
3. Apply the Supabase migration history with:

```bash
supabase db push --db-url "$DATABASE_URL"
```

4. Start the web workspace with `pnpm --filter @mentrily/web dev` (port `3000`). Start the API and edge worker using their package scripts when those services are needed.

The current private source repository is [github.com/xisense0101/mentrily-gem](https://github.com/xisense0101/mentrily-gem). The active implementation branch is `feat/interactive-dnd-course-builder`.
