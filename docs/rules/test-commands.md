<!-- Moved verbatim out of CLAUDE.md (TASK-272). Loaded on demand: CLAUDE.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see CLAUDE.md's trigger table. -->

## Testing: commands, suites and gates

### Which command, when

The Orchestrator and the Developer/Reviewer subagents **must pick the command by situation**, not by habit:

| Situation | Command | What it runs |
|---|---|---|
| Writing code, red-green inner loop | `npm run test:watch` | only specs affected by each save (auto, via import graph) |
| One-shot check of code you just edited | `npm run test:changed` | only specs related to your **uncommitted** changes |
| Fast confidence / pre-deploy smoke | `npm test` | the whole fast tier (~2s test-execution; ~7s wall-clock) |
| Iterating on one slow spec | `vitest run --config vitest.config.all.js tests/e2e/<file>` | that single e2e spec |
| Re-verifying a committed diff (Reviewer) | `npm run test:since -- <base-ref>` | specs affected since `<base-ref>`, including committed changes |
| **Per-ticket hand-off gate** | `npm run test:changed` (or `test:since` post-commit) + `npm test` | changed + fast tier (the named affected e2e specs moved to the wargaming step, 2026-09-16) |
| **Wargaming step (after the review, Workflow step 6)** | the named affected `tests/e2e/**` specs, run against what the adversary says to attack | targeted slow specs, executed here and not earlier |
| **Release / milestone / publish gate** | `npm run test:all` | everything (fast + slow), in two lanes (see below) |

(`test:changed` compares against `HEAD`, which means **uncommitted** changes only — it selects zero specs once the diff is committed. `test:since` is the committed-range equivalent: `npm run test:since -- <base-ref>` runs `scripts/test-since.mjs`, a validating wrapper — NOT a raw `vitest --changed <ref>` — because vitest's CLI parser coerces an all-digit ref like `7627532` to a JS number, which vitest's git module then silently drops (falls back to staged+unstaged only, empty on a clean tree); the wrapper resolves the ref with `git rev-parse --verify` first and forwards a guaranteed-non-numeric `<full-sha>~0` form, failing loudly (non-zero exit) on an unresolvable ref instead of silently selecting zero specs. Use `test:changed` while iterating locally; use `test:since` to reproduce that selection against a base ref — this is what the Reviewer runs at hand-off, since by the time it re-verifies, the Developer's diff is already committed. **A "No test files found" / zero-specs result from `test:since` is a gate FAILURE to investigate, never a green** — it means the ref didn't resolve or nothing was actually diffed, not that nothing changed.)

A third, distinct blind-spot class (TASK-109, found during TASK-101's fix round): **computed dynamic imports**. `tests/framework-bug-report.spec.js` loads its module under test via `await import(pathToFileURL(join(REPO_ROOT, 'src', 'framework-bug-report.js')).href)` — a runtime-computed specifier vitest's static import graph cannot resolve. This defeats **both** `test:changed` (an uncommitted src-only change selects ZERO specs) **and** `test:since` (a COMMITTED src-only change selects ZERO specs whenever the spec file itself sits outside the diff range) — separate from the fs-read blind spot noted in the Rules section below (agent/skill parity sensors, doc-lock specs), which is a fs-read/import distinction rather than a static/dynamic-specifier one. Compensation: run the affected spec file directly (`npx vitest run <spec>`) in addition to the mandatory `npm test` fast tier; a zero-specs result stays a gate FAILURE to investigate, never a green, exactly as above.

### Use-case suite

`tests/use-cases/USE-CASES.md` is the project's primary-flow manifest. Each entry maps a named use case to the spec file(s) covering it. This suite is part of the release gate and runs automatically within `npm run test:all` (vitest.config.all.js includes `tests/**/*.spec.js`). It can also be run in isolation with `npm run test:use-cases`.

Rules:
- **Tickets modify `tests/use-cases/` ONLY when a primary use case changes** (new, changed, or removed use case). Per-ticket spec accretion inside `tests/use-cases/` is not permitted — suite size tracks product surface, not ticket count.
- The manifest is generated once by `generateUseCaseSuite` (wired into `bin/init.js`). Existing files are never overwritten (idempotent). A second `bin/init.js` run on an initialized project skips the generator entirely (`already_initialized` branch).
- For JS/node projects, `generateUseCaseSuite` also emits skeleton `.spec.js` files with `describe` + `it.todo` stubs under `tests/use-cases/<slug>.spec.js`, one per primary use case. Non-JS projects receive the manifest only.
- A meta-spec in `tests/use-case-policy.spec.js` validates that every spec path referenced in `USE-CASES.md` exists on disk. This is a permanent sensor that blocks the gate if the manifest rots.

### Rules

- **The scaled gate applies per ticket:** the Developer runs `npm run test:changed` plus `npm test` (fast tier, ~2s test-execution / ~7s wall-clock), and **names** the affected e2e specs at hand-off without running them — since 2026-09-16 their execution belongs to the wargaming step (the sub-block under Workflow step 6), not to this gate. The Reviewer re-runs the equivalent selection against the committed diff with `npm run test:since -- <base-ref>` plus `npm test` — a green Developer hand-off must reproduce as green here. Because the fast tier runs once at hand-off and again at review, budget roughly its wall-clock figure twice per ticket, not once. The Developer proposes the affected-e2e list; the Reviewer independently assesses its sufficiency and may expand it or escalate to the Orchestrator if under-scoped. `npm test` is mandatory at both steps because the `--changed`/`--since` import graph is blind to files read via `fs` rather than imported (agent/skill parity sensors, doc-lock specs) — an md-only ticket would otherwise run zero sensors. Scoped test selection (`test:changed` / `test:since`) is what keeps per-ticket verification time bounded to the affected specs; the fast tier's own startup/collect cost still scales with spec-file count as the suite grows, so its wall-clock figure is not fixed forever.
- **`test:all` / `test:e2e` run two lanes (TASK-227)** via `scripts/test-all.mjs`: a 4-fork parallel lane, then a serial lane for five process-race specs (`SERIAL_LANE` in that script: task-store-concurrent-writers, task-store-resilience, task-store-hardening, session-lock, atomic-write) that flaked under parallel contention. Why: e2e execution is ~95% of that tier's time (measured on Windows, 162s -> ~79s). The script prints per-lane lines and a summed TOTAL / OVERALL line; counts are summed across both lanes, and a run where no lane selects a file fails with `TEST_ALL_ZERO_SELECTION`. `vitest.config.all.js` stays single-fork for `test:changed` / `test:since`.
- **`npm run test:all` is reserved for release, milestone, and publish points**, and for any ticket that touches test infrastructure or `tasks/schema.json`. `test:changed` and `test:watch` are inner-loop accelerators — the import graph cannot see fixture / data-file / dynamic-path coupling and would silently skip affected specs, which is why full `test:all` still runs at those checkpoints.
- New slow specs (anything calling `makeTmpDir` or spawning a process) go under `tests/e2e/`; pure-logic specs stay at the top level of `tests/`. The folder *is* the tier — keep the boundary clean so the fast tier stays fast.

### dist/ artifact freshness (TASK-049)

`dist/*.cjs` are committed build artifacts bundled by `npm run build:plugin`. Any source change in `bin/` or `src/` that is not followed by a rebuild ships a stale bundle silently. The automated gate is `tests/e2e/dist-parity.spec.js` (runs under `npm run test:all`): it rebuilds all four bundles into a temp dir using the same esbuild config and byte-compares them against committed `dist/`. If they differ, the gate fails with the bundle name and the instruction to run `npm run build:plugin`. **No manual `git diff --stat dist/` check is needed** — `test:all` catches stale dist/ automatically. Remember to commit updated `dist/` after every `npm run build:plugin` that changes the bundles.

### graph-freshness sensor (TASK-169)

Nothing keeps `knowledge/graph/graph.json` synced to `tasks/` except the manual write-at-close convention — a done ticket can land with no corresponding graph node and nothing catches it. The automated gate is `tests/graph-freshness.spec.js` (fast tier — reads the repo's own `tasks/*.json` + `knowledge/graph/graph.json`, same precedent as `tests/use-case-policy.spec.js` reading `USE-CASES.md`, so it runs in both `npm test` and `npm run test:all`): it fails naming every ticket with `status: "done"` that has no `task-<digits>` node in the graph. Tickets in any other status (`todo`/`in_progress`/`blocked`/`in_review`) are never required to have a node. The pure detection logic lives in `src/graph-freshness.js` (`findDoneTicketsMissingGraphNodes`); a fix is landing the missing node via `src/knowledge-graph.js`'s `addNode` (never a hand-edit of `graph.json`).
