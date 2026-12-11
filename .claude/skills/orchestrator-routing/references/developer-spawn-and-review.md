<!-- Moved verbatim out of SKILL.md (TASK-270). Loaded on demand: SKILL.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see SKILL.md's trigger table. -->

## Single developer spawn (TDD eliminado — TASK-212 retiro el tier, la decision del 2026-09-16 elimino el proceso)

Every ticket gets **one** Developer spawn. Historical note: an earlier
two-spawn protocol for the (now-retired) `tdd` tier (TEST mode, then a
separate IMPL-mode spawn) was retired well before the tier itself (agility
review 2026-07-01, recommendation R1) — each spawn paid full cold-context
acquisition, roughly doubling Developer cost per ticket. TASK-212 (2026-08-13
human decision) subsequently retired the `tdd` tier entirely, which retires
the rest of that history along with it: the captured-red-run-evidence /
single-commit machinery this section used to describe applied only to `tdd`
tickets and no longer has anything to document.

For `tests-after` and `uat-only` tickets the Developer is spawned in a **single
spawn** — implement first, add regression locks (tests-after) or no specs
(uat-only), then optionally run UAT. See `agents/developer.md`'s "Red-green
planting" section for the surviving per-test failure-proof discipline (every
new test/spec/lock, not just regression locks, must be proved able to fail
before it lands) — this is the part of the old tests-first protection that
generalized rather than died.

## Three rules against empty tests (TASK-213, 2026-08-13 human decision)

Retiring `tdd` did not fix the root defect: a test written by the same agent
that wrote the implementation, checked against its own code, confirms what
that agent believed — not what the ticket asked for. That is where empty
tests come from. Three rules close that gap; the operational detail
(escalation mechanics, severities) lives in `agents/developer.md` and
`agents/reviewer.md` (with their plugin-root mirrors) — summarized here so
all three live in one place a reader can start from:

- **Regla 1 — cases come from the ticket, not the code.** The Orchestrator
  derives a short plain-text list of "do X, expect Y" cases from the
  acceptance criteria, before dispatching to the Developer (Workflow step 2
  above). The Developer programs against this list. The SAME list is reused
  unchanged as the UAT script at close when `requires_uat: true` (see the
  "UAT procedure" section below) — one artifact, two moments, not two lists
  that can drift. A case changed by the Developer without escalating to the
  human is a HIGH finding at review.
- **Regla 2 — every new test names the harm it prevents.** One line, in the
  test or the hand-off, naming the concrete harm (e.g. "prevents a
  half-written state from being persisted"). A new test without that line is
  a MEDIUM finding at review.
- **Regla 3 — a per-ticket cap on new tests.** New specs may not exceed
  `min(acceptance-criterion count, 3)` without explicit justification in the
  hand-off (TASK-260), and a test that only restates a case Wrecker already
  attacks on the spec is unnecessary. See `agents/developer.md`'s New-test budget section and
  `agents/reviewer.md`'s severity table for the cap's exact severities.

## Review depth rubric — retired (TASK-216)

TASK-216 (2026-08-13 human decision) retired the review-depth rubric and the
lighter review level that used to live in this section. Full review is now
the single, unconditional method: the Orchestrator no longer computes or
states a review depth when spawning the Reviewer (Workflow step 5 above), and
the close comment no longer records one (Workflow step 6 above). Reason
(recorded on the ticket): the Reviewer, not tests-first ordering, is the
control that has actually caught real defects (see TASK-206's after-action);
weakening it with a lighter mode ran against that diagnosis.

**Where the five recurring HIGH-severity classes ended up:** unlost —
`agents/developer.md`'s "Pre-hand-off checklist (agility R3)" is the
canonical list (unspecced path exercised, every new sensor/lock red-green
planted, `dist/` rebuilt, parity copies byte-identical, calibration markers
preserved), and `agents/reviewer.md`'s "Pre-hand-off checklist verification
(agility R3)" section already required the Reviewer to check a stated outcome
for each of the five on every review, unconditionally — that section was
never part of the retired split and needed no change here.

The Reviewer's former tier-audit (E2, `agents/reviewer.md`) is unaffected by
the depth retirement itself — it already ran regardless of depth, and still
runs on every review, unconditionally. TASK-218 (2026-08-13 human decision)
separately rewrote it into the Dangerous-surface gate: it no longer compares
against the ticket's declared tier at all (see ${CLAUDE_PLUGIN_ROOT}/docs/rules/dangerous-surface.md (dev-repo equivalent: docs/rules/dangerous-surface.md)'s "Dangerous
surface" section for why a tier comparison stopped being a usable signal once
`tests-after` became the default tier for all real work), it judges the real
diff against the four dangerous-surface categories directly.
