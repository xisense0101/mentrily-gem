# Mentrily Gem Supabase Schema & RLS Contract Tests

## Migrations

1. `migrations/20261125000100_workspaces_rbac_seats.sql`
   - `public.organizations` with `slug`, `workspace_type`, `custom_hostname`, and `max_seats`.
   - `public.organization_memberships` supporting 7 roles (`owner`, `partner_admin`, `admin`, `instructor`, `proctor`, `hr_interviewer`, `member`).
   - `public.allocate_organization_seat(...)` enforcing seat limits atomically with `SELECT ... FOR UPDATE`.
   - `public.custom_access_token_hook(jsonb)` helper for Supabase Custom Access Token JWT claims.

2. `migrations/20261125000200_modular_courses_and_units.sql`
   - `public.courses`, `public.course_modules`, `public.course_units` supporting 9 unit kinds (`TEXT`, `VIDEO`, `CODE`, `NOTEBOOK`, `CYBER_LAB`, `AI_LAB`, `WHITEBOARD`, `LIVE_SESSION`, `QUIZ`) and 9 execution runtimes (`none`, `onlinecompiler`, `judge0`, `piston`, `jupyterlite`, `webcontainer`, `e2b`, `modal`, `kata`).
   - Supports organization cohorts AND `visibility = 'marketplace'` catalog discovery without leaking draft courses cross-tenant.

3. `migrations/20261125000300_assessments_proctoring_plugins.sql`
   - `public.assessments`, `public.proctoring_sessions`, `public.proctoring_events`, `public.workspace_plugins`, `public.external_integrations`, and transactional `public.outbox_events`.

## Isolated Contract Verification

```bash
bash supabase/tests/run-isolated-postgres.sh
```
