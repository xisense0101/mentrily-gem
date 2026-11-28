# Course Studio implementation audit — 2026-11-26

Scope: the active implementation in `apps/web`, evaluated against `docs/superpowers/plans/2026-11-26-interactive-dnd-course-builder.md` and the five Mentori visual references.

## What is complete and verified

- The domain block contract exists, including 17 block types, public HTTPS validation, legacy-content normalization, and learner quiz-answer redaction.
- The staged-draft migration exists. It provides 256 KB draft limits, atomic module/unit reordering, unit moves, server-side answer checking, and RLS-focused tests.
- The course repository now treats `get_course_units_for_viewer` as its learner/author unit-read boundary and scopes course reads by `organization_id` as defence in depth.
- Legacy rich-text content is no longer inserted with `dangerouslySetInnerHTML`; it is rendered as safe plaintext until the shared sanitized block renderer lands.
- The existing author page now presents a Mentori-inspired curriculum workspace: breadcrumb/action bar, module and lesson outline, explicit draft/published labels, and a compact operational rail. Its create, publish, price, and signed-storage controls retain their pre-existing server actions.

Verification completed locally:

- `pnpm --filter @mentrily/web typecheck`
- `pnpm --filter @mentrily/web test` (17 tests)
- `pnpm --filter @mentrily/web build`
- `pnpm test:db` (isolated migrations/RLS contract suite)

## Material gaps before calling the course experience complete

The current page at `/w/[slug]/courses/[courseId]` is a functional legacy author form/player. It is not yet the planned course overview or lesson studio.

1. The lesson route, palette, drag reordering, staged autosave, undo, preview, and publish flow are now implemented at `/w/[slug]/courses/[courseId]/lessons/[unitId]`.
2. The shared learner `BlockCanvasRenderer` is still pending. The legacy learner player still understands `html`, `summary`, `quizQuestion`, and `starterCode` properties.
3. The Mentori-like curriculum overview is partially implemented; sortable modules/lessons, thumbnail management, and flow-map remain pending.
4. Repository wrappers for reordering/moving/deleting modules and quiz submission remain pending; the draft-save and per-unit publish wrappers are implemented.

## Recommended build order

1. Implement and test pure repository/server-action wrappers around the existing protected RPCs.
2. Add `lesson-store.ts` plus its unit tests, then the accessible click-first content palette with DnD enhancement.
3. Add the shared safe `BlockCanvasRenderer` and migrate the learner player onto it before enabling author preview.
4. Add the lesson-studio route and stage autosaves exclusively in `draft_content`.
5. Replace the author form with the screenshot-aligned curriculum overview, including a compact right rail and responsive mobile sheet.

This order keeps the UX fast and avoids shipping a polished editor whose draft, publish, quiz, or access semantics are incomplete.
