# Mentrily Gem Repository Guide

## Services & Ports
- `apps/web` (`@mentrily/web`): `http://localhost:3000` (Next.js 16.4, Tailwind v4 OKLCH, Mentori-style UI)
- `apps/api` (`@mentrily/api`): `http://localhost:4000` (NestJS 11 + Fastify 5, OpenAPI 3.1 at `/docs`, MCP at `/mcp`)
- `services/proctoring-ws`: `ws://localhost:4100/proctoring` (Go 1.22 high-concurrency WebSocket gateway)

## Architecture Guardrails
- Keep Supabase RLS checks using `(select auth.uid())` inside `initPlan`-safe predicates and lock seat writes with `SELECT ... FOR UPDATE`.
- Keep WebContainer `COOP`/`COEP` headers isolated strictly to `/lab/web/:path*` in `apps/web/next.config.ts`.
- Never route PostHog session replays through Next.js/Vercel rewrites in production; deploy `edge/cloudflare-ingest-worker` (`POSTHOG_INGEST_PROXY_URL`) instead.
- Never load Excalidraw during SSR; keep inside `'use client'` + `next/dynamic(..., { ssr: false })`.
- Always pass `immediatelyRender: false` to TipTap `useEditor` in Next.js 16.
- Run `tracesSampleRate: 0` on Sentry when `dd-trace` is active so OTel tracing does not duplicate or collide.
