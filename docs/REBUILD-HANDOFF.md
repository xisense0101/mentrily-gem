# Mentrily Gem handoff

Updated 2026-11-26. This is the active rebuild workspace. The application is a visual and architectural prototype; it is not yet a production SaaS.

Shared research and execution status now live in the [Linear Research and Execution Hub](https://linear.app/mentrily2/document/mentrily-rebuild-research-and-execution-hub-56a93ce5228f). Update Linear Documents and issues for future research; Notion is no longer the project research log.

## Completed in this pass

- Shared shell has a mobile navigation drawer, visible sign-in access, Escape/backdrop close, current page semantics, and a narrower main layout on phones.
- Home uses the more detailed existing `learning` vector illustration. The illustration component now scopes its accent token correctly. Home and workspace copy distinguish sample data from connected services.
- Email/password sign-in now has a Supabase server action, validation, safe internal redirect, and a disabled configuration state in local preview.
- Keyboard focus is visible globally. Informational cards no longer shift on hover. Existing SVG draw and float classes have motion with reduced-motion override.
- Desktop and 390px mobile smoke tests pass, including drawer navigation and horizontal overflow. Typecheck, unit tests, and production web build pass.

## Current architecture reality

| Surface | Present | Production gap |
| --- | --- | --- |
| Workspace switcher and account | RLS-scoped memberships when configured; four samples only in unconfigured local development | Verify real account and cross-tenant behavior against deployed Supabase |
| Sign-in | Email/password server action and auth confirmation route | Configure Supabase in this repo; complete signup/recovery and test a real email/account round trip |
| Builder | UI with local drafts and a server-side, author-checked course repository foundation | Connect the creator UI, persist versioned course content and jobs |
| API | NestJS modules and bearer validation | Enforce tenant membership and scopes on each operation |
| Keys and plugin installs | In-memory preview | Durable, tenant-scoped storage and secret handling |
| Proctoring | SDK and gateway groundwork | Verify session ownership and persist server-derived evidence |
| Payments and video | Planning endpoints and UI | Provider checkout, webhooks, rooms, access checks |

Do not mark the above services as operational until exercised against real provider accounts and a real tenant journey. Track the authorization boundary in [MEN-13](https://linear.app/mentrily2/issue/MEN-13/connect-mentrily-gem-ui-to-real-tenant-auth-and-enforce-api-membership) before expanding connectors.

## Visual direction

Use the warm paper and plum tokens already in `globals.css`, Phosphor for interface actions, and the existing token-colored editorial SVGs for meaningful empty states and learning diagrams. Use service logos only to identify actual integrations. Keep product copy about the learner, creator, or administrator's task. Avoid showing package names and infrastructure in primary navigation or hero copy. Source and licensing comparisons are in [ILLUSTRATION-SOURCES.md](./ILLUSTRATION-SOURCES.md).

The bundled unDraw illustrations use the [unDraw license](https://undraw.co/license), not MIT. The unused Tabler PNG pack and bundled Solar/Streamline icons need a commercial use and attribution review before distribution. See [MEN-14](https://linear.app/mentrily2/issue/MEN-14/audit-illustration-and-icon-licenses-before-release).

## Next implementation sequence

1. Resolve the signed-in user and real workspace memberships on the server. Hide preview tenants from authenticated production routes.
2. Add centralized API membership and role enforcement with cross-tenant tests.
3. Complete one vertical course journey: create, edit, publish, enroll, learn, and measure progress.
4. Add durable connector installations and provider-specific permission/status UX. Ship only verified integrations as connected.
5. Complete proctoring evidence and actual billing/video workflows with provider webhooks and idempotency.

Linear is the shared work tracker: [MEN-12](https://linear.app/mentrily2/issue/MEN-12/harden-mentrily-gem-workspace-shell-and-replace-demo-claims) records this UI pass, while MEN-13 covers the critical architecture boundary.
