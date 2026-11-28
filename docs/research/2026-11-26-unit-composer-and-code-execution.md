# Unit composer and code execution decisions

Date: 2026-11-26

## Product model

Every unit is an ordered lesson document plus zero or one response workspace.

- Lesson content: text, image, video, PDF, audio, banner, resource, embed, and whiteboard. These blocks form the learner prompt pane and may be repeated.
- Response workspace: MCQ/multi-select, written response, code, web project, Python notebook, cyber lab, or AI lab. These are mutually exclusive within a unit.
- No response workspace: the learner receives a focused, full-width reading/media page.
- One response workspace: the learner receives the resizable Question/Workspace layout; on narrow screens it becomes accessible tabs.

This rule is enforced by the shared contract, author store, AI blueprint conversion, drag/drop insertion, and draft validation. It prevents the former behavior where several competing response blocks could be stored and the learner renderer silently chose one by priority.

## Authoring architecture

The course authoring hierarchy remains Course → Section (`course_module`) → Unit (`course_unit`) → ordered blocks. “Question” is not a separate database hierarchy: MCQ, multi-select, written response, and coding are response block variants inside a unit. This avoids another nested entity while still allowing a section and its units to be managed together.

The lesson editor has three reusable regions:

1. Curriculum rail: sections and units, with the active unit visible.
2. Unit composer: separate Lesson content and Answer workspace lanes.
3. Block palette: content and one-of response tiles with explicit replacement behavior.

## Monaco and tests

The learner code workspace uses Monaco, a language selector, reset/execute/submit controls, and a resizable Test Cases / Terminal / Input drawer. Code blocks support multiple named public and hidden tests. Hidden tests are removed from learner payloads; production-grade hidden scoring must execute from server-owned unit data (or an OnlineCompiler stored problem), never from answer keys sent to the browser.

## OnlineCompiler integration

- Keep `ONLINECOMPILER_API_KEY` server-only. The browser calls the Mentrily API; it never calls OnlineCompiler with the REST key.
- Use `/api/run-code-sync/` for ungraded custom runs and `/api/run-tests/` for authored test suites.
- Convert OnlineCompiler execution time (seconds) to Mentrily milliseconds; memory is reported in KB.
- Preserve provider abstraction so Judge0 and Piston remain fallback strategies.
- Hidden test output is never returned by Mentrily's result mapper.
- Suite-preset mode and custom-test mode have different request shapes and must not be combined.
- A later assessment-hardening phase should use stored problems, version pinning, signed receipts, server-side result persistence, and idempotent webhook processing.

Official references:

- https://onlinecompiler.io/docs
- https://onlinecompiler.io/docs/run-code
- https://onlinecompiler.io/docs/run-tests
- https://onlinecompiler.io/docs/problems
- https://onlinecompiler.io/docs/limits
- https://onlinecompiler.io/docs/websocket
- https://onlinecompiler.io/docs/webhooks
- https://onlinecompiler.io/docs/receipts
- https://onlinecompiler.io/docs/compilers

