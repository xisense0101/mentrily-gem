# Section → Unit → Composable Block Player Plan

**Status:** active implementation
**Reference implementation inspected:** `mentrily-test` CourseBuilder, StudentPreview, UnitRenderer, UnitSidebar, and learner unit route.

## Product model

```text
Course
└── Section[] (stored by the existing course_modules table)
    └── Unit[] (stored by course_units)
        ├── experience profile
        └── ordered LessonBlock[]
```

The UI calls database `course_modules` **Sections**. Renaming the table is unnecessary and risky; the repository is the translation boundary.

## Unit experience profiles

Mentrily Test’s useful learner experiences are retained:

| Profile | Primary authoring block | Learner layout |
| --- | --- | --- |
| Reading | text/media/resource | long-form document |
| MCQ | single-answer quiz | prompt + choice workspace |
| Multi-select | multiple-answer quiz | prompt + multi-choice workspace |
| Coding | code | prompt/editor split |
| Web | web project | HTML/CSS/JS + preview split |
| Descriptive | open-ended | prompt + written response |
| Notebook | notebook | prompt + Python notebook workspace |

Supporting blocks (banner, image, video, PDF, resource, embed, whiteboard, labs, growth blocks) may be placed around the primary block in any unit.

## Architecture decisions

1. **One block document is the source of truth.** Do not maintain a separate preview payload.
2. **One shared learner renderer.** Author preview, direct-unit preview, and course traversal use the same `BlockCanvasRenderer`.
3. **Profiles are derived from blocks.** This avoids a second mutable discriminator becoming stale. The first primary interactive block wins; otherwise the unit is Reading.
4. **Sections map to `course_modules`.** UI language improves without a destructive database rename.
5. **Navigation is flattened deterministically.** Previous/next traverses units by section position then unit position; the sidebar preserves section grouping and direct selection.
6. **Draft/live isolation remains unchanged.** Authors preview `draft_content`; learners receive sanitized published `content` from `get_course_units_for_viewer`.
7. **Heavy runtimes load only for their profile.** Web, notebook, whiteboard, and code execution surfaces stay dynamically isolated so reading units remain light.

## Implementation sequence

- [x] Inspect and map Mentrily Test unit types and navigation behavior.
- [x] Extend contracts for multi-select quiz semantics and the Web project block.
- [x] Add pure `deriveUnitExperienceProfile` and tests.
- [x] Implement shared `BlockCanvasRenderer` for all seven profiles.
- [x] Implement `CoursePreviewPlayer` with section sidebar, direct selection, and previous/next traversal.
- [x] Replace Course Studio’s bespoke preview with the shared renderer.
- [x] Add a seeded full-course preview route covering every profile.
- [x] Add server-side multi-select answer sanitation and order-independent grading.
- [x] Connect live course learner view to the shared player and server-side submissions.
- [x] Add section/unit reorder actions and author overview controls.

## Performance and safety gates

- Quiz answer keys are stripped before learner hydration, including multi-select keys.
- The renderer receives sanitized blocks and never infers correctness client-side in live learner mode.
- Reading routes do not import Web/Notebook/Whiteboard runtimes in their initial bundle.
- Direct unit URLs and next/previous navigation resolve from the same ordered outline.
- Desktop and 390px mobile layouts have no horizontal page overflow.
