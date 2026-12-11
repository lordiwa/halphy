<!-- Moved verbatim out of SKILL.md (TASK-270). Loaded on demand: SKILL.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see SKILL.md's trigger table. -->

## UAT procedure (triggered by `requires_uat: true`, TASK-214)

See ${CLAUDE_PLUGIN_ROOT}/docs/rules/uat.md (dev-repo equivalent: docs/rules/uat.md)'s "UAT step" (Workflow step 4) for why this step exists, the
full `checkUatGuard` union-trigger explanation, and the retired "mandatory
for uat-only; mandatory for tests-after when ACs are human-observable"
phrasing — not repeated here, to avoid the two copies drifting apart (a HIGH
finding already caught them disagreeing once). In short: this step runs
whenever `requires_uat: true`, independently of `verification_tier`, AND it
never skips for a `uat-only` ticket regardless of that ticket's own
`requires_uat` value, because the real gate is a union of the two signals.
See also ${CLAUDE_PLUGIN_ROOT}/docs/rules/uat.md (dev-repo equivalent: docs/rules/uat.md)'s "Observable-by-a-person criterion" section (TASK-214)
for what concretely counts as human-observable when assigning `requires_uat`
at Workflow step 2 above.

1. **Derive the script.** Reuse the observable-case list already derived in
   Workflow step 2 (Regla 1, TASK-213) — the same plain-text "do X, expect Y"
   cases the Developer was briefed against — as the numbered UAT script; do
   not derive a second list from scratch. Renumber or split cases only as
   needed so every AC is covered. Keep it terse: one line per step, no walls
   of evidence — show supporting evidence only when the human asks.
2. **Present to the human.** Show the numbered script and ask the human to work
   through each step, reporting PASS or FAIL (plus optional notes). The human
   may delegate any step's verification back to the Orchestrator; record such
   steps as PASS with a "verified by Orchestrator at the human's request" note
   instead of a bare PASS.
3. **Record the outcome.** Append a comment to the ticket via the existing
   comment mechanism (author `uat`). **This exact convention is mandatory in
   loop mode** (Gate 2 below, `src/close-guard.js`'s
   `hasExplicitHumanVerdictMarker`) and is also the convention to use in
   harness mode, since it satisfies both gates (see step 4 for how the two
   modes differ):
   - **No preamble at all** — the body starts directly at step 1, not even a
     one-line "UAT script:" header. A header line is exactly the channel a
     failure disclosure was found hiding behind in a prior fix round, so a
     "one leading header line" exemption was deliberately rejected.
   - **Every step ends with a literal `Verdict: PASS` or `Verdict: FAIL`**
     label (an optional trailing period is fine). `verdict PASS` (no colon)
     and `Verdict = PASS` do **not** satisfy this — the label must read
     exactly `Verdict:`.
   - **At least as many step blocks as the ticket has acceptance criteria.**
     This is a floor, not per-AC coverage — see the note under step 4.
   - **A strict overall line, with nothing appended:** `Overall result: PASS`
     or `Overall result: FAIL` (the guard also tolerates the shorter
     `Overall: PASS`, though `Overall result:` remains the documented
     canonical form; the FAIL spellings are the recording convention for a
     failed UAT — the marker never accepts any FAIL body, and the ticket
     returns to the Developer). `Overall result: PASS (deferred)` or
     `Overall result: PASS — but see note below` are **rejected**, not
     accepted-with-caveat — mark that step's own verdict `FAIL` instead of
     qualifying the overall line.

   Worked example, verified against the live guard by
   `tests/uat-doc-example-lock.spec.js` (a 2-AC ticket):

   <!-- UAT-WORKED-EXAMPLE:START -->
   1. Run the CSV export, expect a CSV file. Observed: file created. Verdict: PASS
   2. Run the XLSX export, expect an XLSX file. Observed: file created. Verdict: PASS

   Overall result: PASS
   <!-- UAT-WORKED-EXAMPLE:END -->

4. **Gate the done-transition.** A ticket the UAT step applies to (see the
   trigger explained above) cannot move to `done` without a `uat` comment
   that covers every AC with all steps PASS. A failed step sends the ticket
   back to implementation.

   **Harness mode vs loop mode.** In harness mode (a human is present — the
   default), `src/task-store.js`'s uat-only done-guard (`hasRecordedUatVerdict`)
   runs a deliberately LIGHT content check: the body must be non-empty and
   name a PASS verdict and record no FAIL shape — the strict per-step
   `Verdict:` label and overall-line grammar above are NOT required. In loop
   mode (no human present by definition), Gate 2 below
   (`hasExplicitHumanVerdictMarker`) enforces the full strict grammar, or
   requires `loop_auth.uat_delegated_to_orchestrator`. Recording the strict
   format above satisfies both checks, so use it regardless of mode.

   Two documented tradeoffs, worth knowing wherever a `uat` comment is
   recorded:
   - The AC-count check (loop mode's Gate 2) is a **floor, not per-AC coverage**:
     nothing ties a given step block to a specific AC, so duplicate step
     numbering (two blocks both labelled "1.") still satisfies a 2-AC floor
     with only one AC actually addressed.
   - Harness mode's `hasRecordedUatVerdict` FAIL check can match bare prose
     that merely mentions "overall" and "fail" with no verdict-line
     structure at all — e.g. "no overall failures were observed" — which
     would false-deny a genuinely passing UAT. This is a deliberate
     fail-closed tradeoff: a false-deny costs the human one re-edit, never an
     autonomous wrong close.
