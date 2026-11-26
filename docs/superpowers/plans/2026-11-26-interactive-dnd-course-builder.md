# Interactive Drag-and-Drop Course Builder & Unified Mentori UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a full drag-and-drop block-based Course & Lesson Studio (`Add Content` palette -> block canvas, sortable modules & cross-module lessons, interactive `@xyflow/react` Curriculum Map, staged draft/publish, server-side graded quizzes, Supabase Storage thumbnails/assets, and Image 4 Workspace Dashboard & theme refresh) using strictly existing installed packages.

**Architecture:** Nested schema-validated `LessonBlock[]` inside `course_units.draft_content` / `content` JSONB pairs fast reads with staged draft isolation (`course_units.status`) and atomic PL/pgSQL two-pass negative-position RPCs (`reorder_course_modules`, `reorder_course_units`, `move_course_unit`, `delete_course_module`, `delete_course_unit`) that never violate Postgres unique position constraints. UI separates Workspace Dashboard (`/w/[slug]`), Course Overview (`/w/[slug]/courses/[courseId]`), and distraction-free Drag-and-Drop Lesson Studio (`/w/[slug]/courses/[courseId]/lessons/[unitId]`), sharing one `BlockCanvasRenderer` across Author `Preview` and Enrolled Learner Views.

**Tech Stack:** `@dnd-kit/react@0.5.3`, `@tiptap/react@3.35.0` (`StarterKit`), `@xyflow/react@13.0.3`, `@excalidraw/excalidraw@0.18.1`, `zustand@5.1.0`, `@phosphor-icons/react`, `@iconify/react`, `zod@4.3.6`, Next.js 16 App Router, NestJS 11, Supabase SSR / Postgres / Storage (`mentrily-assets`).

**Spec:** [2026-11-26-interactive-dnd-course-builder-design.md](file:///home/xisense/Desktop/Mentrily/mentrily-gem/docs/superpowers/specs/2026-11-26-interactive-dnd-course-builder-design.md)

## Global Constraints
- Strictly use existing installed packages (`@dnd-kit/react`, `@tiptap/react`, `@tiptap/starter-kit`, `@xyflow/react`, `@excalidraw/excalidraw`, `zustand`, `@phosphor-icons/react`, `@iconify/react`, `@supabase/ssr`, `@supabase/supabase-js`); zero new npm installs.
- Author autosaves write strictly to `course_units.draft_content` without altering live `course_units.content` until `publish_course_unit` or `publish_course` executes.
- Learner views never receive quiz `correctIndex` answers (`sanitizeBlocksForLearner` removes answer keys server-side before hydration).
- `get_workspace_dashboard_stats` restricts non-staff `member` users to their own completion/XP data and anonymizes staff leaderboard rows (`Learner #<short>`).
- Keep `supabase/migrations/` free of `storage.*` DDL so `pnpm test:db` (`run-isolated-postgres.sh` on plain Postgres) passes without Supabase Storage schema extensions.
- Keep unit `draft_content` JSONB <= 262,144 bytes (`256 KB`) and restrict `embed` / media external URLs to safe `https://` origins (blocking private/loopback IPs and `javascript:`).
- Maintain `1440px` desktop and `390px` mobile zero horizontal overflow and keyboard/click accessibility for all drag-and-drop operations.

## Review Focus
1. **Unique `(course_id, position)` / `(module_id, position)` swap collision during concurrent drag-reorder:** Tested in Task 2 via permutation reorder + cross-module `move_course_unit` SQL assertions.
2. **Quiz answer key exposure in Student browser payloads:** Tested in Task 1 (`sanitizeBlocksForLearner` strips `correctIndex`) & verified in Task 3 server hydration.
3. **Unsaved TipTap text or Excalidraw scene loss when dragging blocks or clicking `Done`/`Preview`:** Tested in Task 4 (`lesson-store.test.ts` + explicit flush before route exit).
4. **Privilege/PII leak in `get_workspace_dashboard_stats` for `member` role:** Tested in Task 2 SQL contract tests comparing staff vs. `member` callers.
5. **SSRF/XSS via `embedUrl` or broken expired 1-hour Supabase Storage links in saved lessons:** Tested in Task 1 (`https://` private-IP rejection) & Task 3 server-side dynamic URL signing from `storagePath`.

---

### Task 1: Domain Contracts & Block Normalization (`@mentrily/contracts`)

**Files:**
- Create: `packages/contracts/src/course-blocks.ts`
- Modify: `packages/contracts/src/course.ts:1-87`
- Modify: `packages/contracts/src/index.ts:1-6`
- Test: `packages/contracts/src/contracts.test.ts`

**Interfaces:**
- Consumes: `UnitKindSchema`, `ExecutionProviderTargetSchema` from `packages/contracts/src/course.ts`.
- Produces: `LessonBlockSchema`, `LessonBlock`, `UnitDraftPayloadSchema`, `PALETTE_BLOCK_CATALOG`, `normalizeUnitContentToBlocks(kind, rawContent)`, `sanitizeBlocksForLearner(blocks)`, `deriveUnitKindFromBlocks(blocks, fallbackKind)`.

- [ ] **Step 1: Write failing unit tests in `packages/contracts/src/contracts.test.ts`**
  Add tests asserting:
  - `LessonBlockSchema` accepts all 17 block types (`text`, `image`, `video`, `pdf`, `audio`, `banner`, `resource`, `code`, `embed`, `quiz`, `open_ended`, `cyber_lab`, `ai_lab`, `notebook`, `whiteboard`, `upsell`, `referral`) and rejects `http://127.0.0.1` or `javascript:alert(1)` inside `embed.embedUrl`.
  - `normalizeUnitContentToBlocks('CYBER_LAB', { html: '<p>Hi</p>', quizQuestion: 'Q?', quizChoices: ['A', 'B'], correctChoiceIndex: 0, starterCode: 'print(1)' })` yields ordered `[text, quiz, code]` blocks, and `sanitizeBlocksForLearner` removes `correctIndex` from `quiz` blocks while preserving non-quiz fields.
  - `deriveUnitKindFromBlocks` maps `cyber_lab` -> `{ kind: 'CYBER_LAB', executionProvider: 'e2b' }`, `ai_lab` -> `{ kind: 'AI_LAB', executionProvider: 'modal' }`, and `code` -> `{ kind: 'CODE', executionProvider: 'onlinecompiler' }`.
- [ ] **Step 2: Run tests to confirm RED**
  Run: `pnpm --filter @mentrily/contracts test`
  Expected: FAIL (`normalizeUnitContentToBlocks` / `LessonBlockSchema` not exported).
- [ ] **Step 3: Implement `packages/contracts/src/course-blocks.ts` and re-export via `packages/contracts/src/index.ts`**
  Define `safeExternalHttpsUrl` validator blocking non-HTTPS URLs and private/loopback hostnames (`localhost`, `127.*`, `10.*`, `192.168.*`, `169.254.*`, `[::1]`), `LessonBlockSchema` union, `PALETTE_BLOCK_CATALOG` grouped into `content` / `interactive` / `marketing`, `normalizeUnitContentToBlocks`, `sanitizeBlocksForLearner`, and `deriveUnitKindFromBlocks`. Update `CourseBlueprintSchema` / exports cleanly without breaking existing imports.
- [ ] **Step 4: Build & verify contracts tests pass**
  Run: `pnpm --filter @mentrily/contracts build && pnpm --filter @mentrily/contracts test`
  Expected: PASS (zero TS errors, all contract tests green).

---

### Task 2: Staged Drafts, Grading, Atomic Reorder & Dashboard Stats Migration (`supabase/`)

**Files:**
- Create: `supabase/migrations/20261126000200_dnd_blocks_reorder_and_thumbnails.sql`
- Modify: `supabase/tests/contract_rls.sql:150-185`

**Interfaces:**
- Consumes: `courses`, `course_modules`, `course_units`, `course_enrollments`, `unit_completions`, `private.is_organization_author`, `private.is_organization_member`.
- Produces SQL RPCs: `update_course_overview`, `update_course_unit_draft`, `publish_course_unit`, updated `publish_course`, `submit_course_unit`, `reorder_course_modules`, `rename_course_module`, `delete_course_module`, `reorder_course_units`, `move_course_unit`, `delete_course_unit`, `get_workspace_dashboard_stats`.

- [ ] **Step 1: Add failing contract assertions to `supabase/tests/contract_rls.sql`**
  Append SQL tests checking:
  - `reorder_course_modules` permutes 2+ modules without unique constraint error and rejects cross-course/duplicate arrays.
  - `move_course_unit` transfers a unit to a second module at index `0` and compacts source positions, while rejecting cross-course moves.
  - `update_course_unit_draft` stages `draft_content` invisible to already-enrolled student reads until `publish_course_unit` promotes it, and rejects >256 KB payloads (`22023`).
  - `submit_course_unit` rejects wrong quiz answer (`22023`), records `score = 100` and `responses` on correct answer, and non-author cannot call `delete_course_unit` / `rename_course_module` (`42501`).
  - `get_workspace_dashboard_stats` returns org-wide anonymized `top_learners` for instructor/owner while restricting `member` caller to self-only data.
- [ ] **Step 2: Run isolated DB test to verify RED**
  Run: `pnpm test:db`
  Expected: FAIL (`function public.reorder_course_modules(...) does not exist`).
- [ ] **Step 3: Author `supabase/migrations/20261126000200_dnd_blocks_reorder_and_thumbnails.sql`**
  Implement schema additions (`courses.thumbnail_path`, `course_units.status`, `course_units.draft_content`, `unit_completions.responses`), migration backfill for published units, and all `SECURITY DEFINER` RPCs using `FOR UPDATE` locking + negative two-pass updates (`-(idx + 1)` -> `idx`), strict `revoke all` / `grant execute ... to authenticated`, and zero `storage.*` references.
- [ ] **Step 4: Run isolated DB tests and apply cleanly to remote Supabase Postgres**
  Run: `pnpm test:db` and apply SQL + `schema_migrations` record (`20261126000200`) on `$DATABASE_URL` followed by `NOTIFY pgrst, 'reload schema';`.
  Expected: `mentrily-gem isolated PostgreSQL migrations & RLS contract tests passed.` and exit code `0` on remote DB.

---

### Task 3: Next.js Course Repository, Reorder Wrappers & Dynamic Storage Signing (`apps/web/src/lib/courses/`)

**Files:**
- Create: `apps/web/src/lib/courses/storage-urls.server.ts`
- Modify: `apps/web/src/lib/courses/repository.ts:1-445`
- Modify: `apps/web/src/lib/courses/server.ts:1-60`
- Modify: `apps/web/src/lib/courses/marketplace.server.ts:1-130`
- Test: `apps/web/src/lib/courses/repository.test.ts`

**Interfaces:**
- Consumes: Task 1 helpers (`LessonBlock`, `normalizeUnitContentToBlocks`, `sanitizeBlocksForLearner`, `deriveUnitKindFromBlocks`) & Task 2 RPCs.
- Produces: Extended `CourseSummary` (`thumbnailPath?`, `thumbnailUrl?`), `CourseUnit` (`status`, `blocks`, `draftBlocks?`), `WorkspaceDashboardStats`, `signCourseThumbnailUrl`, `hydrateBlockAssetUrls`, `updateCourseOverview`, `updateCourseUnitDraft`, `publishCourseUnit`, `submitCourseUnit`, `reorderCourseModules`, `renameCourseModule`, `deleteCourseModule`, `reorderCourseUnits`, `moveCourseUnit`, `deleteCourseUnit`, `getWorkspaceDashboardStats`, plus `*ForRequest` wrappers in `server.ts`.

- [ ] **Step 1: Write failing Vitest cases in `apps/web/src/lib/courses/repository.test.ts`**
  Test:
  - `getCourseWorkspaceView` strips `correctIndex` from learner quiz blocks (`!('correctIndex' in block)`), while author view (`isAuthor = true`) preserves `draft_content` & `correctIndex`.
  - `reorderCourseModules`, `reorderCourseUnits`, `moveCourseUnit`, `updateCourseUnitDraft`, and `submitCourseUnit` validate UUIDs/inputs cleanly before invoking matching SQL RPCs and reject invalid inputs with `CourseRepositoryError('invalid_input')`.
- [ ] **Step 2: Run web unit tests to confirm RED**
  Run: `pnpm --filter @mentrily/web test`
  Expected: FAIL (`reorderCourseModules` not found / quiz answer assertion fails).
- [ ] **Step 3: Implement `storage-urls.server.ts`, repository methods, `server.ts`, and thumbnail signing in `marketplace.server.ts`**
  - Keep `storage-urls.server.ts` responsible strictly for signing `mentrily-assets` paths dynamically (`createSignedUrl(..., 3600)`), cleaning up previous storage objects on best-effort thumbnail `Reset`, and performing narrow public thumbnail lookups on `status = 'published' AND visibility = 'marketplace'` courses when `SUPABASE_SERVICE_ROLE_KEY` exists cleanly on the server.
  - Update `repository.ts` `getCourseWorkspaceView` to detect author membership once, hydrate `draft_content` for authors or `content` (sanitized via `sanitizeBlocksForLearner`) for learners, and implement all new RPC wrappers.
- [ ] **Step 4: Run web unit tests and typecheck to verify GREEN**
  Run: `pnpm --filter @mentrily/web typecheck && pnpm --filter @mentrily/web test`
  Expected: PASS across all web test files.

---

### Task 4: Interactive Drag-and-Drop Lesson Studio & Shared Block Renderer (`apps/web/src/components/course-studio/`, `lessons/[unitId]/`)

**Files:**
- Create: `apps/web/src/components/course-studio/lesson-store.ts`
- Create: `apps/web/src/components/course-studio/lesson-store.test.ts`
- Create: `apps/web/src/components/course-studio/ContentBlockPalette.tsx`
- Create: `apps/web/src/components/course-studio/BlockEditorItem.tsx`
- Create: `apps/web/src/components/course-studio/BlockEditorCanvas.tsx`
- Create: `apps/web/src/components/course-studio/BlockCanvasRenderer.tsx`
- Create: `apps/web/src/components/course-studio/LessonStudioWorkspace.tsx`
- Create: `apps/web/src/app/w/[slug]/courses/[courseId]/lessons/[unitId]/actions.ts`
- Create: `apps/web/src/app/w/[slug]/courses/[courseId]/lessons/[unitId]/page.tsx`

**Interfaces:**
- Consumes: Task 1 `LessonBlock`, `PALETTE_BLOCK_CATALOG`, `deriveUnitKindFromBlocks`; Task 3 `updateCourseUnitDraftForRequest`, `publishCourseUnitForRequest`, `submitCourseUnitForRequest`, `hydrateBlockAssetUrls`; `authorizedApiFetch` + Supabase Storage signed upload helper.
- Produces: Route `/w/[slug]/courses/[courseId]/lessons/[unitId]`, `useLessonStudioStore`, and reusable `<BlockCanvasRenderer />` exported cleanly for Task 5 Learner View & Lesson Studio `Preview` mode.

- [ ] **Step 1: Write failing unit tests in `apps/web/src/components/course-studio/lesson-store.test.ts`**
  Test:
  - `insertBlockAt(blockType, index)` inserts a valid defaulted block at exact slot `index` and records undo snapshot.
  - `reorderBlocks(fromIndex, toIndex)` updates block sequence without mutating existing arrays and `undo()` restores prior blocks cleanly.
  - `markSaved()` clears `isDirty` only if no newer mutation occurred mid-flight (`saveGeneration` check).
- [ ] **Step 2: Run store tests to verify RED**
  Run: `pnpm --filter @mentrily/web exec vitest run src/components/course-studio/lesson-store.test.ts`
  Expected: FAIL (`lesson-store` missing).
- [ ] **Step 3: Implement `lesson-store.ts`, `ContentBlockPalette.tsx`, `BlockEditorItem.tsx`, `BlockEditorCanvas.tsx`, `BlockCanvasRenderer.tsx`, `LessonStudioWorkspace.tsx`, and `/lessons/[unitId]` route**
  - Match Images 1 & 3 visually: top breadcrumb + `Done` / `Preview` / `Publish` pill header; right **`Add Content`** 3-column categorized tile grid using `@dnd-kit/react` `useDraggable` + click-to-insert; center `BlockEditorCanvas` document canvas using `DragDropProvider`, `useDroppable` between blocks, tilted vibrant `#6f33f0` `DragOverlay` ghost, `useSortable` `DotsSixVerticalIcon` handles, inline `@tiptap/react` (`StarterKit`) formatting bar + AI synthesize action on `text` blocks, signed Supabase Storage uploader + **Mentori Editorial SVG Picker** in `image` blocks, dynamic `@excalidraw/excalidraw` in `whiteboard`, live `/v1/code-execution/run` in `code`, and `800ms` debounced autosave + explicit flush before `Done`/`Preview`.
  - Build `BlockCanvasRenderer.tsx` cleanly to power both Author `Preview` mode and Enrolled `Learner View`, submitting quiz answers & open-ended text to `submitCourseUnitAction` and showing per-quiz validation feedback.
- [ ] **Step 4: Run web typecheck & unit tests to verify GREEN**
  Run: `pnpm --filter @mentrily/web typecheck && pnpm --filter @mentrily/web test`
  Expected: PASS (zero TS errors, `lesson-store.test.ts` green).

---

### Task 5: Course Overview Hub (`Image 2`), Sortable Curriculum, `@xyflow/react` Map & AI Builder Bridge

**Files:**
- Create: `apps/web/src/components/course-overview/CurriculumOverviewEditor.tsx`
- Create: `apps/web/src/components/course-overview/CurriculumFlowMap.tsx`
- Modify: `apps/web/src/app/w/[slug]/courses/[courseId]/actions.ts`
- Modify: `apps/web/src/app/w/[slug]/courses/[courseId]/CourseStudioPlayer.tsx`
- Modify: `apps/web/src/app/w/[slug]/courses/[courseId]/page.tsx`
- Modify: `apps/web/src/app/w/[slug]/builder/actions.ts`

**Interfaces:**
- Consumes: Task 3 repository wrappers (`reorderCourseModulesForRequest`, `renameCourseModuleForRequest`, `deleteCourseModuleForRequest`, `reorderCourseUnitsForRequest`, `moveCourseUnitForRequest`, `deleteCourseUnitForRequest`, `updateCourseOverviewForRequest`, `submitCourseUnitForRequest`), Task 4 `<BlockCanvasRenderer />`.
- Produces: Complete Image 2 Course Overview (`Curriculum Preview` + `Pricing Plan` + `Thumbnail` Upload/Reset + pastel guide `EditorialIllustration` cards), interactive `nodesDraggable={true}` `@xyflow/react` map, updated Learner tab reusing `<BlockCanvasRenderer />`, `localStorage` fallback when in unauthenticated preview mode, and AI Blueprint saving formatted `LessonBlock[]` items into `draft_content`.

- [ ] **Step 1: Add unit test or extend `repository.test.ts` + `draft-input.test.ts` verifying AI blueprint block conversion helper**
  Write pure helper test verifying AI module `{ lessonHtml, quizQuestion, starterCode }` transforms cleanly into valid `LessonBlock[]` conforming to `LessonBlockSchema`.
- [ ] **Step 2: Run tests to confirm RED if new helper isn't defined yet**
  Run: `pnpm --filter @mentrily/web test`
- [ ] **Step 3: Implement `CurriculumOverviewEditor.tsx`, `CurriculumFlowMap.tsx`, and refactor `/w/[slug]/courses/[courseId]/` + `/builder/actions.ts`**
  - Left column: sortable module cards (`useSortable` + rename/delete) containing cross-module draggable lesson rows (`DragDropProvider` calling `reorderUnitsAction` & `moveUnitAction`), purple square unit badges (`"<N> blocks · Code & Quiz"`), per-lesson **`Draft`/`Published`** status pill, inline `+ Add Module` / `+ Lesson`, `Edit Lesson` link to `/lessons/[unitId]`, and toggle to interactive `CurriculumFlowMap` (`@xyflow/react` with `nodesDraggable={true}`).
  - Left bottom: Pricing & Marketplace Plan card (`Free` vs USD price + `Publish Course`).
  - Right rail: Thumbnail card (`Upload` PNG/JPG -> signed upload -> `updateCourseOverviewAction`, `Reset`), plus pastel quick-guide cards featuring `EditorialIllustration`.
  - Allow external Marketplace learners (`courses` public lookup fallback in `page.tsx`) and local preview mode cleanly without 404.
- [ ] **Step 4: Run web typecheck & unit tests to verify GREEN**
  Run: `pnpm --filter @mentrily/web typecheck && pnpm --filter @mentrily/web test`
  Expected: PASS.

---

### Task 6: Mentori Global Theme Refresh & Live Workspace Dashboard (`Image 4`)

**Files:**
- Create: `apps/web/src/components/dashboard/WorkspaceHomeDashboard.tsx`
- Modify: `apps/web/src/app/globals.css:1-126`
- Modify: `apps/web/src/components/shell/AppShell.tsx:100-250`
- Modify: `apps/web/src/app/w/[slug]/page.tsx:1-150`
- Modify: `apps/web/src/app/page.tsx:1-190`

**Interfaces:**
- Consumes: Task 3 `getWorkspaceDashboardStatsForRequest`, existing `EditorialIllustration`, `FirstWinChecklist`, `PlayTimelineWhiteboard`.
- Produces: Unified Image 4 theme tokens & `AppShell` styling (dark plum `#22192f` active sidebar pill, dark `#1c162b` bottom workspace switcher card, crisp bordered cards), and `WorkspaceHomeDashboard` rendered on `/w/[slug]`.

- [ ] **Step 1: Add pure dashboard formatting helper & unit test (e.g., percentage pill distribution & chart SVG polyline bounds)**
  Verify segmented pill bar buckets (`50%`, `25%`, etc.) clamp cleanly to `[0, 100]` and zero-division yields clean `0%` defaults when a new empty workspace has `0` courses.
- [ ] **Step 2: Run helper test to verify RED**
  Run: `pnpm --filter @mentrily/web test`
- [ ] **Step 3: Implement `globals.css`, `AppShell.tsx`, `WorkspaceHomeDashboard.tsx`, `w/[slug]/page.tsx`, and `page.tsx` polish**
  - Match Image 4 cleanly while honoring Mentrily copy/routes: greeting header, quick-create `+` pill ribbon, KPI cards with purple duotone icon squares, interactive SVG trend chart (`Weekly / Monthly / Yearly` tabs + hover point tooltip), anonymized Top Learners / Active Courses table, segmented progress pill bar (`Passed`, `In Progress`, `Enrolled`, `Not Started`), and transparent `EditorialIllustration` hero/guide accents across Workspace Hub, Marketplace, Labs, Exam, Live, and Admin shells.
- [ ] **Step 4: Run typecheck & unit tests across full workspace**
  Run: `pnpm typecheck && pnpm test`
  Expected: PASS across all packages.

---

### Task 7: Integration Build, End-to-End Drag-and-Drop Verification & Visual Check

**Files:**
- Modify: `apps/web/tests/smoke.spec.ts`

**Interfaces:**
- Verifies end-to-end across Chrome Playwright (`1440px` + `390px`), `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:db`, and Go `go test -count=1 -race`.

- [ ] **Step 1: Expand `apps/web/tests/smoke.spec.ts`**
  Update authenticated E2E flow so after creating a course draft, it navigates into Course Overview, uploads or inspects Thumbnail / Pricing, opens the Drag-and-Drop Lesson Studio (`/lessons/[unitId]`), drags or inserts blocks (`Text`, `Code`, `Quiz`) from `Add Content`, reorders blocks cleanly, verifies `Preview` renders sanitized quiz without leaking `correctIndex`, tests `Publish`, opens Marketplace, verifies Workspace Dashboard charts/KPIs on `/w/<slug>`, checks `/w/<slug>/exam` proctoring session, and verifies `1440px` + `390px` zero overflow and zero console errors.
- [ ] **Step 2: Stop running dev/api daemons cleanly, run full verification suite**
  Run: `pnpm --filter @mentrily/contracts build && pnpm typecheck && pnpm test && pnpm build && pnpm test:db && cd services/proctoring-ws && go test -count=1 -race -v ./...`
  Expected: Exit code `0`, zero failures.
- [ ] **Step 3: Restart local `:4100`, `:4000`, `:3000` daemons and execute Chrome Playwright E2E + screenshot visual inspection**
  Run: `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/google-chrome pnpm --filter @mentrily/web exec playwright test --reporter=list` + capture headless screenshots of `/w/mentrily-academy`, `/w/.../courses/...`, and `/w/.../lessons/...` into `scratch/` and inspect them via `read_file` to verify UI & illustrations alignment.
