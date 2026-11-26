# Mentrily Interactive Drag-and-Drop Course Builder & Unified Mentori UI Design

**Date:** 2026-11-26  
**Approach:** Approach A — Nested JSONB Block Canvas + Unified Mentori UI Polish (Zero New Package Dependencies)  
**Target Workspace:** `/home/xisense/Desktop/Mentrily/mentrily-gem`

---

## 1. Intent & Why

Turn Mentrily's disconnected course authoring surfaces (`AiCourseBuilderWorkspace` in `localStorage` + static `CourseStudioPlayer` add forms) into a richly illustrated, interactive drag-and-drop authoring studio backed by a cohesive Mentori-aligned visual theme across every page:
1. **Drag-and-Drop Lesson Studio (Images 1 & 3):** Drag and drop modular content tiles (`Text`, `Image` [upload OR crisp Mentori editorial SVG preset], `Video`, `PDF Viewer`, `Audio`, `Banner`, `Resource`, `Code`, `Embed`, `Quiz`, `Open-ended`, `Cyber Lab`, `AI GPU`, `Notebook`, `Whiteboard`, `Upsell`, `Referral`) from the right **`Add Content`** palette directly into insertion slots on the lesson canvas, drag-reorder blocks via `::` handles, format text inline with `@tiptap/react`, and test live Student **`Preview`**.
2. **Course Overview Hub (Image 2):** Drag-reorder modules and lessons (within and across modules via atomic Postgres RPCs), view per-lesson **`Draft` / `Published`** badges, upload/reset Course Thumbnails into Supabase Storage (`mentrily-assets`), manage pricing & Marketplace visibility, inspect the unlocked interactive `@xyflow/react` Curriculum Map, and open any lesson in the block editor.
3. **Workspace Home Dashboard & Global Theme (Image 4):** Refresh `AppShell` navigation chrome across all routes (dark plum `#22192f` active pills, dark bottom workspace switcher card `#1c162b`, crisp thin-bordered cards on warm `#fcfbf8` surface with soft pastel lavender/peach/sage illustrations), and upgrade `/w/[slug]` with quick-create pills, live KPI cards, interactive SVG activity chart, Top Learners XP leaderboard, and segmented Progress pill bar.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Use strictly existing installed packages:** `@dnd-kit/react` (`0.5.3`), `@tiptap/react` + `@tiptap/starter-kit` (`3.35.0`), `@xyflow/react` (`13.0.3`), `@excalidraw/excalidraw` (`0.18.1`), `zustand` (`5.1.0`), `@phosphor-icons/react`, `@iconify/react`, and `@supabase/ssr` / `@supabase/supabase-js`.
- **Staged Draft Edits & Per-Lesson Publishing:** Author autosaves write into `course_units.draft_content` (and `course_units.status = 'draft'`) without exposing half-edited blocks to enrolled learners until `Publish Lesson` or `Publish Course` promotes `draft_content` -> `content`.
- **Graded Student Interactivity:** Persist quiz & open-ended learner responses cleanly in `unit_completions` (`score` + `responses`), strip `correctIndex` from learner payloads on the server before hydration, gate unit completion when graded `quiz` blocks are present, run `code` blocks live against `/v1/code-execution/run`, and launch `cyber_lab`/`ai_lab`/`notebook` blocks smoothly into `/labs` and `/lab/web`.
- **Rich Visuals & Cohesive Illustrations Throughout:** Blend `EditorialIllustration` (`undraw-editorial.json` CSS-token-recolored transparent SVGs) across empty drop targets, Image block editorial illustration pickers, Image 2 thumbnail fallback & quick-guide cards, and Dashboard empty/header panels with zero harsh white background boxes.
- **Full Mobile (`390px`) & Keyboard Accessibility:** Every drag-and-drop operation works with keyboard (`move up/down`, click-to-insert) and collapses cleanly without horizontal overflow.

### Non-Goals
- No third-party npm chart installs (`recharts`) or extra TipTap package installs.
- No separate `lesson_blocks` SQL table (intra-lesson blocks live inside schema-validated JSONB on `course_units`).
- No cross-page multi-user CRDT cursor synchronization in this milestone.

### Anti-Goals
- Never leak `correctIndex` quiz answers in Learner View props or Server Component payloads.
- Never allow non-staff `member` users to read other members' completion/XP rows via `get_workspace_dashboard_stats`.
- Never embed unguarded `storage.*` DDL inside `supabase/migrations/` that would break `pnpm test:db` (plain isolated PostgreSQL without Supabase's `storage` schema).

---

## 3. Data Contracts & Postgres Schema

### 3.1 `@mentrily/contracts` (`packages/contracts/src/course.ts`)
- **`LessonBlockSchema`** (discriminated union by `type` with `id: string`):
  - **Content:** `text` (`html`), `image` (`url`, `storagePath?`, `presetIllustration?`, `alt`, `caption`), `video` (`url`, `title`, `durationMinutes?`), `pdf` (`title`, `url`, `storagePath?`), `audio` (`title`, `url`, `storagePath?`), `banner` (`tone: 'lavender' | 'peach' | 'sage' | 'dark'`, `heading`, `body`), `resource` (`label`, `url`, `storagePath?`), `code` (`language`, `starterCode`, `expectedStdout`), `embed` (`title`, `embedUrl` — `https://` validated, blocking private/loopback IPs)
  - **Interactive & Labs:** `quiz` (`question`, `choices[]`, `correctIndex`), `open_ended` (`prompt`, `rubric`), `cyber_lab` (`presetId`, `objective`), `ai_lab` (`presetId`, `objective`), `notebook` (`starterPython`, `objective`), `whiteboard` (`title`, `scene` JSON)
  - **Marketing & Growth:** `upsell` (`targetCourseId?`, `targetOrgSlug?`, `headline`, `ctaLabel`), `referral` (`rewardText`, `sharePrompt`)
- **Helpers in `@mentrily/contracts`:**
  - `normalizeUnitContentToBlocks(kind, content)`: safely parses `content.blocks` or converts legacy `html`, `summary`, `objective`, `quizQuestion`, `starterCode` fields seamlessly on read.
  - `sanitizeBlocksForLearner(blocks)`: strips `correctIndex` from `quiz` blocks before passing to Student Learner View so answers cannot be inspected in client state; grading evaluates on the server!

### 3.2 Supabase Migration (`supabase/migrations/20261126000200_dnd_blocks_reorder_and_thumbnails.sql`)
1. **Column Upgrades:**
   - `alter table public.courses add column if not exists thumbnail_path text;`
   - `alter table public.course_units add column if not exists status text not null default 'draft' check (status in ('draft', 'published'));`
   - `alter table public.course_units add column if not exists draft_content jsonb;`
   - `alter table public.unit_completions add column if not exists responses jsonb not null default '{}'::jsonb;`
   - Backfill existing published courses cleanly inside migration (`update public.course_units u set status = 'published', draft_content = u.content from public.courses c where c.id = u.course_id and c.status = 'published'`).
2. **Staged Authoring, Publish & Grading RPCs (`SECURITY DEFINER`, `set search_path = ''`):**
   - `update_course_overview(p_course_id, p_title, p_description, p_thumbnail_path)`: author-checked overview + thumbnail storage path update.
   - `update_course_unit_draft(p_unit_id, p_title, p_draft_content, p_estimated_minutes)`: author-checked + 256 KB `pg_column_size` guard + auto-derives `kind`/`execution_provider` from primary interactive block (`cyber_lab` -> `e2b`, `ai_lab` -> `modal`, `notebook` -> `jupyterlite`, `code` -> `onlinecompiler`, else `quiz`/`whiteboard`/`text`) without mutating live `content`.
   - `publish_course_unit(p_unit_id)`: promotes `coalesce(draft_content, content)` -> `content`, sets `status = 'published'`, bumps `courses.updated_at`.
   - Updated `publish_course(p_course_id)`: promotes all unit `coalesce(draft_content, content)` -> `content`, sets all units `status = 'published'`, marks `courses.status = 'published'`, increments `current_revision`.
   - `submit_course_unit(p_unit_id, p_quiz_answers jsonb, p_open_responses jsonb)` *(and preserves `complete_course_unit(p_unit_id)` cleanly for quizless units)*: evaluates submitted quiz answers server-side against `course_units.content->'blocks'` (`quiz` blocks' `correctIndex`), rejects completion if any required quiz answer is wrong (returning clear per-quiz pass/fail feedback + score %), and inserts/upserts `unit_completions (unit_id, user_id, score, responses)` cleanly!
3. **Atomic Reorder, Rename & Delete RPCs (`FOR UPDATE` + two-pass negative swap avoiding unique index violations):**
   - `reorder_course_modules(p_course_id, p_module_ids uuid[])`
   - `rename_course_module(p_module_id, p_title, p_summary)`
   - `delete_course_module(p_module_id)` (compacts remaining module positions `0..N-1`)
   - `reorder_course_units(p_module_id, p_unit_ids uuid[])`
   - `move_course_unit(p_unit_id, p_target_module_id, p_target_position)` (same-course validated, closes source gap, shifts target slot atomically)
   - `delete_course_unit(p_unit_id)` (closes position gap `0..N-1` cleanly)
4. **Role-Gated Dashboard Aggregation RPC:**
   - `get_workspace_dashboard_stats(p_organization_id uuid)` (`SECURITY DEFINER`):
     - Verifies membership (`private.is_organization_member`).
     - Computes org `seats_used`, `max_seats`, `total_courses`, `published_courses`, `total_enrollments`.
     - If caller role is staff (`owner`, `partner_admin`, `admin`, `instructor`, `hr_interviewer`, `proctor`): returns org-wide `completed_units_count`, `activity_series` (`weekly`/`monthly` buckets from enrollments & completions), anonymized `top_learners` (`Learner #<short>`, `xp = completed * 100 + avg_score`, `completed_units`), and `progress_breakdown` (`passed`, `in_progress`, `enrolled`, `not_started`).
     - If caller is `member`: restricts completion/XP/progress metrics strictly to caller's own `auth.uid()` without disclosing other learners' rows.
5. **Isolated DB Tests (`supabase/tests/contract_rls.sql`) & Remote Apply:** Test every new RPC, cross-tenant denial, quiz server-side grading pass/fail, and member PII isolation in `pnpm test:db`, then apply cleanly to `db.asqlpdlfqchygenzokjo.supabase.co`.

---

## 4. UI Modules, Visual Refresh & Illustrations

### 4.1 Global Mentori Visual Polish (Image 4 Across All Pages)
- **`apps/web/src/app/globals.css` & `apps/web/src/components/shell/AppShell.tsx`:**
  - Clean thin-bordered white surface cards (`--surface: #ffffff`, subtle `#352343`/7% border) on warm `#fcfbf8` background with soft radial lavender/peach corner highlights matching Image 4.
  - Dark-plum active navigation pill (`bg-[#22192f] text-white`) in sidebar alongside clean category groupings (`Workspace`, `Learning & Labs`, `Growth & Control`) and dark bottom workspace switcher card (`bg-[#1c162b] text-white`).
- **`WorkspaceHomeDashboard.tsx` (`/` & `/w/[slug]`):**
  - **`/` (Landing / Onboarding):** Keeps the welcoming onboarding hero + `FirstWinChecklist` + `PlayTimelineWhiteboard` for visitors, and renders a crisp workspace jump banner + quick actions when signed in.
  - **`/w/[slug]` (Workspace Hub Dashboard — Image 4):** Features greeting (`Welcome back, <Workspace>`), quick-create pill bar (`Course Studio +`, `Cyber Lab +`, `Proctored Exam +`, `Live Webinar +`, `Admin Portal +`), KPI cards with purple duotone badges, crisp custom interactive **SVG Activity & Progress Chart** (`Weekly / Monthly / Yearly` tabs + hover point popover), **Top Courses / Learners Leaderboard** (`Rank` badges + `XP` + eye preview), and **Students Progress Segmented Pill Bar** backed by `get_workspace_dashboard_stats` in live workspaces (or clean labeled preview metrics in preview mode) + transparent `EditorialIllustration` accents.

### 4.2 Course Overview Hub (`apps/web/src/app/w/[slug]/courses/[courseId]/` — Image 2)
- Refactored into focused server & client modules (`CourseOverviewClient.tsx`, `CurriculumFlowGraph.tsx`, `CourseLearnerView.tsx`):
  - **Curriculum Preview (Left):**
    - Drag-reorderable Modules (`useSortable` handles + inline rename/delete/`+ Add Module`).
    - Drag-reorderable Lessons inside and across modules (`@dnd-kit/react`, saving via `reorder_course_units` & `move_course_unit`), purple square icons summarizing block count & type (`"3 blocks · Code & Quiz"`), per-lesson **`Draft` / `Published`** pill badge, inline **`+ Lesson`** creator, and **`Edit Lesson`** button -> `/w/[slug]/courses/[courseId]/lessons/[unitId]`.
    - **`Curriculum Flow`** view toggle unlocking interactive `@xyflow/react` dragging (`nodesDraggable={true}`) across Module & Lesson nodes with client layout memory and topological sync.
  - **Pricing & Marketplace Plan (Bottom Left):** Workspace-only / Public Marketplace selector, USD price, and `Publish Course`.
  - **Thumbnail & Author Guides (Right Rail):** Upload PNG/JPG to `mentrily-assets` (dynamically signed for rendering via server/helper), `Reset`, and pastel quick-guide cards featuring `EditorialIllustration` (`designer-mindset`, `online-test`) matching Image 2.
  - **Course Builder Bridge (`/w/[slug]/builder`):** AI Course Builder's `Save Blueprint to Workspace` creates structured `LessonBlock[]` items directly in `draft_content` and routes into Course Overview.

### 4.3 Interactive Drag-and-Drop Lesson Studio (`apps/web/src/app/w/[slug]/courses/[courseId]/lessons/[unitId]/` — Images 1 & 3)
- Dedicated distraction-free studio:
  - **Top Chrome:** Breadcrumb `Courses / <CourseTitle> / <LessonTitle>`, live `Saved` / `Autosaving...` / `Undo` (`zustand` history stack), **`Done`** button back to Overview, **`Preview`** toggle (renders the exact shared `BlockCanvasRenderer` in Student view with live quiz submission & code execution), and **`Publish`** (promotes draft -> live via `publish_course_unit`).
  - **Center Interactive Block Canvas (`BlockEditorCanvas.tsx`):**
    - `@dnd-kit/react` `DragDropProvider` (`PointerSensor` + `KeyboardSensor`) + rotated vibrant `#6f33f0` purple `DragOverlay` ghost card while dragging.
    - Explicit dropzones (`useDroppable`) between every block + empty-canvas illustrated dropzone (`EditorialIllustration` `"designer-mindset"` `"Drag any content tile here or click a tile on the right"`).
    - Every block card provides `::` `DotsSixVerticalIcon` drag handle, keyboard move up/down buttons, duplicate/delete actions, and tailored inline controls (`@tiptap/react` `StarterKit` rich formatting bar on `text` blocks + AI "Synthesize Lesson" button; signed Storage upload + **Mentori Editorial SVG Picker** on `image` blocks; OnlineCompiler live `"Run Test"` on `code` blocks; `@excalidraw/excalidraw` lazy MIT canvas on `whiteboard` blocks; strict `https://` check on `embed` blocks; structured `quiz`, `open_ended`, `banner`, `video`, `pdf`, `audio`, `resource`, `cyber_lab`, `ai_lab`, `notebook`, `upsell`, `referral`).
  - **Right `Add Content` Palette (`ContentBlockPalette.tsx`):**
    - 3-column square tiles (`Content`, `Interactive & Labs`, `Marketing Tools`), each implementing both `useDraggable` AND click/Enter insertion, collapsing cleanly into an accessible drawer/panel on `390px` mobile.

---

## 5. Settled Product Decisions & Builder Calls

- **Confirmed Product Decisions (from discussion):**
  1. **Staged Drafts & Per-Lesson Status:** `course_units` carries `status ('draft' | 'published')` and `draft_content`, so authors autosave freely without disrupting live enrolled students until `Publish`.
  2. **Persisted Grading & Completion Gating:** Server-side quiz verification + `unit_completions.responses`/`score` storage, hidden `correctIndex` in Student views, live `code` sandbox runs, and `/labs` launch integration.
  3. **Role-Scoped Workspace Dashboard on `/w/[slug]` + Intro Hero on `/`:** Staff see org-wide anonymized metrics & progress charts on `/w/[slug]`; members see their own progress; `/` keeps the onboarding hero + whiteboard cleanly.
- **Explicit Builder Calls:**
  1. **Storage Asset URL Signing & `pnpm test:db` Safety:** Store immutable `storagePath` inside JSONB/`courses.thumbnail_path`, re-sign dynamically in server loaders (`SUPABASE_SERVICE_ROLE_KEY` narrow public-course thumbnail lookup for `/marketplace`), keep bucket RLS outside isolated Postgres migration runner, and unlink cleanly on `Reset` (with best-effort old asset delete).
  2. **Module/Lesson Rename & Delete RPCs + Automatic Primary `unit.kind` Derivation:** Provided via `rename_course_module`, `delete_course_module`, `delete_course_unit` (gap-compacted `FOR UPDATE`), and automatic `kind`/`execution_provider` derivation on draft save.
  3. **Cross-Tenant Marketplace View & Local Preview Mode:** `/w/[slug]/courses/[courseId]` serves external Marketplace learners via scoped org lookup, and falls back to an interactive `localStorage` preview store cleanly when Supabase env is unconfigured.
  4. **Curriculum Flow Map Granularity:** Interactive `nodesDraggable={true}` Module + Lesson cards inside `@xyflow/react` saving visual `(x, y)` coordinates locally while syncing dragged order to Postgres.

---

## 6. Verification Plan
- **Contracts & Unit Tests:** Block union parsing, `normalizeUnitContentToBlocks`, `sanitizeUnitBlocksForLearner` (confirming `correctIndex` omitted), `zustand` studio reorder/insert/undo actions, and repository RPC tests.
- **Database Tests (`pnpm test:db`):** Apply `20261126000200` cleanly in isolated Postgres + remote Supabase; verify module/unit reorder, cross-module move, gap compaction on delete, staged `draft_content` isolation vs `published` reads, quiz answer gating, and `get_workspace_dashboard_stats` role boundaries.
- **Monorepo Build & E2E (`playwright`):** Full `pnpm typecheck && pnpm test && pnpm build` + Chrome Playwright E2E testing dragging tiles from `Add Content` onto the canvas, reordering blocks, editing TipTap text, saving & verifying `Preview`, reordering modules/lessons in Course Overview, and verifying desktop (`1440px`) + mobile (`390px`) zero overflow & zero console errors.
