# Mentrily product progress and next slices — 2026-11-28

## Current implementation state

### Working vertical slices

- Multi-tenant workspace shell, role-aware dashboards, workspace switching, onboarding, and account recovery.
- Course creation, module/lesson curriculum authoring, drag-and-drop lesson blocks, preview/publish flow, learner player, attempts, and marketplace distribution.
- Modular assessments with coding, MCQ, multi-select, and open-ended questions; setup gate; countdown; autosave; review/submit; warning termination; persisted sessions and audit events.
- OnlineCompiler-backed execution with public/hidden tests and provider abstraction for fallback execution.
- AI course authoring and AI hiring services with typed structured output and server-side provider selection.
- LiveKit webinar/interview stage, AI voice interview console, hiring rubric flow, and HR assessment-link builder.
- Proctoring transport with Skilliq client signals, Supabase Realtime/Go WebSocket failover, Postgres event persistence, and invigilator audit controls.
- Admin connector/plugin surface, API-key scopes, webhook delivery surfaces, domain controls, analytics exports, and MCP endpoints.

### 2026-11-28 exam-camera slice

- Replaced the fixed-corner exam camera with a viewport-bounded floating panel.
- Mouse and touch dragging use pointer capture so movement continues outside the video surface.
- Arrow keys reposition the focused panel; Shift + Arrow provides fine movement.
- Resize/minimize transitions re-clamp the panel so it cannot become unreachable.
- HR interview mode now keeps independent interviewer and candidate video elements.
- The rotate control switches the visible feed without reconnecting or republishing LiveKit tracks.
- Candidate preview stays muted and mirrored; interviewer video remains unmirrored with remote audio handled separately.
- Added `/demo/exam?mode=hr_live_interview` and `/demo/exam?mode=ai_proctored` seeded review routes.
- Added unit coverage for viewport clamping and a Chromium flow covering camera setup, feed switching, and dragging.
- Polished the camera into a larger 208×144 desktop / 160×112 mobile glass PiP, removed the noisy feed-name status chip, reduced the switch control, and added interruptible feed cross-fades.
- Camera position persists for the browser session; `Home` or a double-click restores the bottom-right dock, and mobile resize containment is regression-tested.
- Unified both stages of Monaco initialization behind the editor-shaped skeleton so the exam no longer flashes the library's generic `Loading...` fallback.

### 2026-11-28 managed course-media slice

- Added Mux Direct Uploads for authored video: browser uploads go straight to Mux while tokens remain server-only.
- Added persisted upload, asset, playback, and processing metadata to the typed lesson-block contract.
- The course studio now shows upload progress, processing status, hosted Mux previews, manual status refresh, safe removal, and an external HTTPS fallback.
- Learners use Mux's responsive hosted player once a video is ready; processing videos receive a clear availability state instead of a broken player.
- Supabase Storage remains the private signed-upload path for images, PDFs, audio, and downloadable resources, now with type/size validation and course-scoped RLS policies.
- The supplied Mux token pair was validated using a read-only API request (HTTP 200); it is injected into the local dev process and is not stored in source control.
- Mux status and deletion actions verify the server-authored organization/course passthrough before exposing playback metadata or deleting an upload.

### 2026-11-28 curriculum productivity slice

- Added a Duplicate Lesson action to every curriculum row.
- Live workspaces duplicate the source draft through the protected course action; local preview duplicates in browser state.
- Copies receive fresh unit/block IDs, preserve the full composable block arrangement, append “(copy)” to the title, and always start as drafts.

### 2026-11-28 platform integration audit

- Cloudflare Worker: implemented PostHog event/replay proxying, sensitive query stripping, cookie/auth header removal, tenant-host KV lookup, and origin forwarding. Unit tests: 4 passing. Deployment still requires production KV binding, `APP_ORIGIN`, and encrypted `EDGE_PROXY_SECRET`/other secrets.
- PostHog: browser proxy initialization and URL/token redaction were already present. Added stable Supabase-user identification, reset on sign-out, organization grouping, and `workspace_switched` capture. The project token remains environment-only.
- API: Nest API tests pass (11 files / 51 tests), including commerce, proctoring, AI hiring, integrations, and MCP.
- MCP: Streamable HTTP `POST /mcp`, RFC 9728 metadata, scoped API-key/JWT/internal-secret authentication, and production-by-default auth are implemented. The ecosystem API now supports manager-gated key minting, metadata listing, revocation, bounded 1–3650 day lifetimes, expiry enforcement, best-effort last-used telemetry, and one-time-secret rotation.
- AI interviewer: launch, persisted turns, browser speech/text fallback, interviewer follow-ups, rubric evaluation, LiveKit handoff, and Kombo scorecard write-back are implemented. Remaining production work is a real LiveKit Agents worker/provider, server-side STT/TTS fallback, consent/retention controls, and two-browser audio/video E2E.
- Added active-session cancellation end-to-end; cancelled sessions are persisted, shown in history, and reject further candidate turns.
- Shell UI: rebuilt the workspace switcher with search, role metadata, active-state confirmation, seat capacity meter, initials, and manage-spaces action; navigation remains keyboard/mobile accessible.

## Remaining production gates

These are integration/deployment gates rather than missing UI shells:

1. Run authenticated end-to-end suites against a disposable Supabase environment after every migration.
2. Verify LiveKit token issuance and two-participant camera/audio publishing using production-like credentials.
3. Load-test proctoring event ingestion and failover under simultaneous exam sessions.
4. Run the authored-media migration in the target Supabase project and verify upload/delete flows as an authenticated author.
5. Complete provider-level contract tests for external connectors using sandbox credentials and webhook replay fixtures.
6. Establish visual-regression baselines for learner, author, exam, hiring, webinar, admin, and mobile breakpoints.
7. Add deployment smoke gates for Cloudflare edge routing, custom domains, Supabase RLS, Sentry, Datadog, and PostHog event schemas.

### 2026-11-28 MCP credential lifecycle slice

- Added `expires_at` and `last_used_at` to `workspace_api_keys`, with an expiry index and Supabase migration `20261128000200_api_key_lifecycle.sql` applied to the connected project.
- API-key authentication rejects revoked or expired credentials before issuing a principal; usage timestamps are recorded best-effort so a telemetry adapter cannot break authentication.
- Added `POST /v1/ecosystem/api-keys/:keyId/rotate`; rotation revokes the old credential, preserves its name/scopes, and returns a replacement plaintext secret exactly once.
- Admin Ecosystem Console now lets workspace managers choose a lifetime and rotate keys, showing expiry/last-use metadata without rendering stored hashes or full secrets.
- Regression coverage includes fresh-secret rotation and expired in-memory credential rejection; focused API suite is green.

## Recommended implementation order

1. Authenticated exam + LiveKit two-browser E2E.
2. Course media upload/storage pipeline and authoring progress recovery.
3. Partner portal lifecycle: invite, organization provisioning, catalog assignment, reporting, and billing ownership.
4. Connector installation lifecycle: OAuth, secret vaulting, health checks, retries, and audit logs.
5. Performance budgets and visual baselines before expanding additional surface area.

