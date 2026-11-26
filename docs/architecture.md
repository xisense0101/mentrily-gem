# Mentrily Gem Architecture Overview

## Monorepo Workspaces

- `apps/web` — Next.js 16.4 (Turbopack) + React 19.3 + Tailwind CSS v4 OKLCH semantic tokens (`@theme inline`) + Mentori-inspired editorial workspace shell (`AppShell`, URL-sovereign `/w/[slug]` workspace switcher, cookie-hydrated sidebar, `cmdk`).
- `apps/api` — NestJS 11 + Fastify 5 (`rawBody: true`, `@fastify/helmet`) + `nestjs-zod` OpenAPI 3.1 + Scalar (`/docs`) + Streamable HTTP Remote MCP (`/mcp`, RFC 9728 metadata).
- `services/proctoring-ws` — Go 1.22 high-concurrency WebSocket gateway (`/proctoring`) with HS256 JWT validation and sliding-window rate limits.
- `edge/cloudflare-ingest-worker` — Cloudflare Worker reverse proxy (`/m-events` -> PostHog without Vercel/Next egress cost) + KV custom hostname lookup for Cloudflare for SaaS partner domains.
- `packages/contracts` — Canonical Zod v4 schemas and shared TypeScript contracts (`@mentrily/contracts`).
- `supabase` — Forward SQL migrations (`initPlan` RLS, `FOR UPDATE` atomic seat caps, 9 unit types, proctoring tiers, outbox events) + isolated Postgres test harness.

## Key Capabilities Wired

1. **AI Course Authoring:** 3-click intent -> Vercel AI SDK v7 `Output.object` paused outline -> dual-mode `@dnd-kit/react` outline + `@xyflow/react` mindmap + TipTap v3 (`immediatelyRender: false`).
2. **Polyglot Execution & Cyber/AI Labs:** `CodeExecutionService` defaulting to `OnlineCompiler.io` (sync + batch `/api/run-tests/`) with toggleable `Judge0` & `Fixture`, plus `LabsService` routing `JupyterLite`, `WebContainers` (COOP/COEP), `E2B` Firecracker Cyber VMs, `Modal` GPUs, and `Kata` ranges.
3. **Tiered Proctoring:** `@skilliq/proctoring-sdk` (`useScreenDisciplineSDK`) + MediaPipe / Silero VAD / SEB SHA-256 verification + Go `/proctoring` telemetry gateway.
4. **Telemetry, Flags & Connectors:** Spotify Confidence WASM + OpenFeature->PostHog bridge, Sentry v11 (`tracesSampleRate: 0`), Datadog `dd-trace`, Svix webhooks, Linear webhook verification, Notion `2025-09-03` `dataSources` + chunking guards, Discord `?wait=true` embeds, and Kombo ATS webhook verification.
