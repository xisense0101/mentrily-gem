# Mentrily Gem Production Runbook & Service Provisioning

## 1. Local Verification (Zero Paid Credentials Required)
- **Postgres & RLS Contract Tests:** `pnpm test:db`
  Spins up a disposable PostgreSQL cluster via `supabase/tests/run-isolated-postgres.sh`, runs all migrations, and verifies 7-role RBAC, `FOR UPDATE` seat limits, marketplace isolation, and proctoring outbox logging.
- **Go Proctoring Gateway:** `pnpm test:go`
  Verifies HS256 JWT ticket signatures, sliding-window rate limits, and `/healthz`.
- **Workspace Unit Tests & Builds:** `pnpm build && pnpm typecheck && pnpm test`

## 2. Connecting Production Third-Party Services
1. **Supabase:** Link project (`supabase link --project-ref <ref>`), push migrations (`supabase db push`), enable Custom Access Token Hook pointing to `public.custom_access_token_hook`, and connect Edge/Serverless queries to Supavisor port `6543` (`5432` Session Mode for PostHog Batch Exports).
2. **Cloudflare:** Deploy `edge/cloudflare-ingest-worker` (`wrangler deploy`), bind `TENANT_HOSTS_KV`, point `POSTHOG_INGEST_PROXY_URL` to your Worker origin (`https://ingest.mentrily.com`), and enable R2 presigned buckets + Turnstile site keys.
3. **Code Execution & Labs:** Set `ONLINECOMPILER_API_KEY` (`CODE_EXECUTION_PROVIDER=onlinecompiler`) with optional `JUDGE0_URL` toggle, plus `E2B_API_KEY` (Firecracker Cyber VMs) and `MODAL_TOKEN_ID` / `MODAL_TOKEN_SECRET` (GPU AI Labs).
4. **Telemetry & Flags:** Supply `CONFIDENCE_FLAG_CLIENT_SECRET`, `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `SENTRY_DSN` (`tracesSampleRate: 0`), and preload `dd-trace` via `node --import dd-trace/initialize.mjs dist/main.js`.
5. **Connectors & Billing:** Set `SVIX_AUTH_TOKEN`, `LINEAR_WEBHOOK_SECRET`, `NOTION_API_KEY` (API `2025-09-03`+ with R2 asset re-upload under 1h), `DISCORD_BOT_TOKEN`, `KOMBO_WEBHOOK_SECRET`, and `STRIPE_SECRET_KEY` (Connect Separate Charges & Transfers).
