<!-- Moved verbatim out of SKILL.md (TASK-270). Loaded on demand: SKILL.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see SKILL.md's trigger table. -->

## Autonomous loop

The `/halphy:loop` command runs a goal-driven drive loop that
self-drives the per-ticket workflow toward a stated goal (label or explicit key
set). Full protocol is in `commands/loop.md`; the durable contract lives here.

### Loop-ctl CLI

The four loop-machinery modules — session-lock, operating-mode,
loop-checkpoint, loop-auth — are invoked exclusively through
`${CLAUDE_PLUGIN_ROOT}/dist/loop-ctl.cjs`, never via a bare `src/` import, so
the loop is executable on a plugin install (where no framework `src/` exists on
disk). `--repo-root` may be omitted and falls back to `CLAUDE_PROJECT_DIR` or
the process cwd. Every subcommand prints exactly one JSON line to stdout:
`{"ok":true, ...}` on success (exit 0), or `{"ok":false,"code":"...","message":"..."}`
on failure (exit non-zero) — `code` mirrors the underlying error's code (e.g.
`E_LOCK_HELD`) and `message` carries diagnostic detail such as the lock
holder's identity.

| Subcommand | Wraps | Flags |
|---|---|---|
| `acquire` | `acquire()` (session-lock) | `--repo-root`, `--holder`, `--staleness-ms` |
| `renew` | `renew()` (session-lock) | `--repo-root`, `--holder` |
| `release` | `release()` (session-lock) | `--repo-root`, `--holder` |
| `get-mode` | `getMode()` (operating-mode) | `--repo-root` |
| `set-mode` | `setMode()` (operating-mode) | `--repo-root`, `--mode` |
| `checkpoint` | `writeLoopCheckpoint()` (loop-checkpoint) | `--repo-root`, `--current-ticket`, `--phase`, `--iteration`, `--completed-this-run`, `--run-started-at` |
| `resume-point` | `resumePoint()` (loop-checkpoint) | `--repo-root` (reads the active bundle + full task list internally) |
| `landed-commits` | `ticketHasLandedCommits()` (loop-checkpoint) | `--key` (reads `git log --oneline` output from stdin; no `--repo-root` — does not spawn git or touch the bundle) |
| `grant-unattended` | `grantUnattended()` (loop-auth) | `--repo-root`, repeatable `--opt-in <switch>` |
| `drafts-count` | `listDraftEntries()` (knowledge, TASK-111 AC4) | `--repo-root` — feeds `draftEntryCount` into Gate 5's `consolidationGate` |

### Single-active-session lock requirement

The loop MUST acquire the TASK-061 advisory lock (`loop-ctl.cjs acquire`)
before driving any ticket, passing a longer `--staleness-ms` override in loop
mode (e.g. 30-60 min in ms; default 5 min elsewhere) so a slow ticket doesn't
make the lock look abandoned. Renew the lock at every phase boundary — after
the ticket's `in_progress` transition, after each Developer subagent return,
and after each Reviewer subagent return — not just once per iteration (see
`commands/loop.md` Step 1/Step 2 for the exact cadence). If `acquire` returns
`"code":"E_LOCK_HELD"`, the loop stops and surfaces the holder's identity to
the human — the message names the current holder's `holder_id` (when
supplied) alongside pid/hostname. The lock is released in a finally-style step
on exit, pause, or any unhandled error. A held lock blocks other sessions.

### Operating-mode auto-flip (TASK-063)

The session bundle carries a `mode` field (`'harness'` | `'loop'`, default
`'harness'`). The loop auto-flips this field via `loop-ctl.cjs set-mode`:

- **After `acquire` succeeds (Step 1):** run
  `loop-ctl.cjs set-mode --repo-root <repoRoot> --mode loop` to signal that
  autonomous driving has started. This is recorded on the session bundle for
  downstream tooling to read.
- **Before `release` (Step 3, finally-style):** run
  `loop-ctl.cjs set-mode --repo-root <repoRoot> --mode harness` first, then run
  `loop-ctl.cjs release`. This ensures the mode is reset even if an unhandled
  error cut the loop short.

The mode can also be set manually outside the loop via
`/halphy:mode` (see `commands/mode.md`) — useful for crash
recovery if the loop exited without resetting the mode.

`setMode` is idempotent and validates the value against the `OPERATING_MODES`
enum (`['harness', 'loop']`); any other value throws immediately before any I/O.

### Five hard-stop gates

The loop pauses and surfaces to the human at each gate unless a standing-
authorization switch (see below) lifts it. This is the canonical gate list —
`commands/loop.md` carries the same five gates with Gate 5's operational
detail (the `consolidationGate` call) but defers to this section as
authoritative for the gate/switch contract.

1. **Destructive / irreversible ops** — close-to-done (ticket → `done`),
   push to remote, branch deletion, release tagging, database migrations.
   The loop never closes a ticket autonomously unless `auto_close_on_green_review`
   is recorded in the session bundle.

2. **UAT verdicts** — tickets with `verification_tier: uat-only` require
   human-confirmed UAT steps. The loop cannot self-satisfy a UAT verdict. This
   loop-mode gate (`src/close-guard.js`'s `loopModeCloseGuard` Gate 2) is
   tier-scoped only: it checks `task.verification_tier === 'uat-only'`, not
   the `requires_uat` union `checkUatGuard` uses, and nothing in the code or
   the ticket record — including TASK-222 AC6, which required any surviving
   harness/loop difference to be written down with its reason — documents
   this scoping as intentional, so it is an unjustified gap rather than a
   deliberate one. The residual is narrow: `loopModeUatCommentGuard` blocks
   any `author: 'uat'` write in loop mode regardless of tier, and
   `checkUatGuard` still requires an on-disk, AC-covering `uat` comment
   before close, so what this gate alone fails to catch is only a
   `tests-after` + `requires_uat: true` ticket whose `uat` comment was
   recorded earlier in harness mode without an explicit human verdict
   marker.
   Gate lifted only by `uat_delegated_to_orchestrator` (human pre-authorizes
   orchestrator-verified steps, each recorded as "PASS — verified by Orchestrator
   at the human's request").

3. **Genuinely ambiguous scope** — if acceptance criteria are contradictory or
   under-specified, or the loop cannot determine which ticket to work next, it
   surfaces the ambiguity. No autonomous guess is ever made. No authorization
   switch covers this gate — it is never liftable, including under the
   unattended preset below.

4. **Release / version-bump / publish** — any action that bumps `package.json`,
   writes a CHANGELOG entry, tags a release, or publishes an artifact is a hard
   stop. Gate lifted only by `auto_version_bump_on_milestone`.

5. **Phase / consolidation checkpoint** — after every `consolidateEvery`
   tickets completed in a run (default 5), the loop must pause so the human
   can consolidate the batch (review what shipped, update the knowledge base
   / brain graph) before continuing. Gate lifted only by `auto_consolidate` —
   but lifting the ticket-count pause never skips knowledge work:
   `consolidationGate` still reports `draftsPending` (see "Knowledge capture
   at ticket close" below) even when `auto_consolidate` is granted, and the
   human's role at consolidation is to curate that batch (promote/discard),
   not to author each entry from scratch.

### Standing-authorization switches

Switches are recorded in the session bundle under `loop_auth` (default all
`false` — most conservative, all gates ON):

| Switch | Gate lifted |
|---|---|
| `auto_close_on_green_review` | Gate 1 (close-to-done only) |
| `auto_push_after_close` | Gate 1 (push after close only) |
| `uat_delegated_to_orchestrator` | Gate 2 |
| `auto_version_bump_on_milestone` | Gate 4 |
| `auto_consolidate` | Gate 5 |

Switches are session-scoped. The human must state them explicitly; the
Orchestrator records the grant in the session bundle and re-reads `loop_auth`
at each gate. Switches do not persist across sessions unless re-stated.

### Unattended-mode preset (TASK-075)

For a human who wants the loop to run without per-step supervision, a single
up-front grant is available via
`loop-ctl.cjs grant-unattended --repo-root <repoRoot> [--opt-in <switch>]...`
instead of stating each switch individually. The preset (`UNATTENDED_PRESET`)
sets:

- `auto_close_on_green_review: true`
- `uat_delegated_to_orchestrator: true`
- `auto_consolidate: true`

`auto_push_after_close` and `auto_version_bump_on_milestone` are **strictly
opt-in** — the preset leaves both `false`; the human must pass them explicitly
via repeated `--opt-in` flags (e.g. `loop-ctl.cjs grant-unattended --repo-root <repoRoot> --opt-in auto_push_after_close`)
to lift Gate 1's push or Gate 4.

Gate 3 (genuinely ambiguous scope) has **no switch** in `LOOP_AUTH_SWITCHES`
and is never liftable — not even under the unattended preset. An ambiguous
ticket always surfaces to the human, regardless of how many switches are
granted.

**"Without per-step supervision" is not "without any stop" (2026-09-16).** The
preset lifts switches; it cannot lift what has no switch. Besides Gate 3, the
human approval of the use-case list (Workflow step 2 / `commands/loop.md` step
3) and the wargaming pass survive the preset unconditionally — neither is one
of the five gates and neither has an entry in `LOOP_AUTH_SWITCHES`. An
unattended loop still pauses once per ticket, before the Developer is spawned,
to get the use cases approved: that approval is the definition of what gets
built and the reference the wargaming pass verifies against, so a switch that
self-satisfied it would leave the loop with nothing to verify.

### Developer Bash allowlist — enforcement boundary (TASK-091)

The TASK-086 ticket-text fencing above is a prompt-level mitigation only: it
tells the Developer to treat ticket-derived text as data, but the Developer
still held an unrestricted `Bash` tool — the actual sink an injected
instruction would need to reach. `node bin/init.js --apply-permissions`
closes that gap: it derives a scoped `Bash(...)` allowlist from the project's
declared `dev_stack` (a `## Stack`-section entry in PROJECT.md, e.g.
`- dev_stack: [python]`) and surgically patches `agents/developer.md`'s (and
its `.claude/agents/` parity copy's) `tools:` frontmatter line — core
`Bash(git:*)`, `Bash(npm:*)`, `Bash(node:*)`, `Bash(npx:*)` always included,
plus per-stack additions (e.g. `python` → `Bash(pytest:*)`/`Bash(pip:*)`/
`Bash(python:*)`). Unknown `dev_stack` values are rejected before any write,
mirroring `--apply-models`. Re-apply after hand-editing PROJECT.md the same
way: `node bin/init.js --apply-permissions` (idempotent — a second run
reports zero changed files).

**This is the enforcement boundary that complements the fencing above,
especially under the unattended preset (no human gate before Bash executes)
— but it is not a sandbox.** A `Bash(pattern:*)` entry is a prefix match on
the command string, not a semantic guarantee: `Bash(node:*)` still permits
running arbitrary JavaScript, `Bash(git:*)` still permits any git subcommand
within that prefix. The allowlist constrains *which* binaries the Developer
can invoke; it says nothing about what those binaries are told to do once
invoked.

### Backstops (no silent truncation)

- **Hard iteration ceiling** (`maxIterations`, default 20): the loop stops and
  surfaces a reason when the ceiling is reached.
- **Consecutive no-progress ceiling** (`maxNoProgress`, default 3): stops when
  no ticket is selected for N consecutive iterations (blocked/in_review/dep cycle).
- **Reviewer retry limit** (`maxReviewerRetries`, default 2): a single ticket
  may bounce back to the Developer at most twice on a HIGH finding; on the third
  HIGH the loop surfaces and stops.
- On any early stop the loop MUST log the reason to the session bundle and list
  every ticket that was skipped or not started. No silent truncation.

### goalStuck

The loop calls `goalStuck(tasks, goal)` (from `src/drive-loop.js`) to detect
when the goal is not satisfied but no ticket is selectable (all remaining goal
tickets are blocked, in_review, or have unsatisfied dependencies). On stuck:
log the blocking conditions, surface a summary, and stop — do not spin.

### Loop checkpointing (TASK-084)

A crash between a ticket's `in_progress` transition and its close must never
leave the ticket permanently invisible to `selectNextTicket` (which only
matches `status === 'todo'`). The loop-checkpoint module, invoked via
`loop-ctl.cjs checkpoint` / `loop-ctl.cjs resume-point`, closes this gap with a
writer and a pure decision helper:

- **`loop-ctl.cjs checkpoint --repo-root <repoRoot> --current-ticket <key> --phase <phase> [--iteration <n>] [--completed-this-run <n>] [--run-started-at <iso>]`**
  (wraps `writeLoopCheckpoint`) — call at **every** phase boundary: after
  ticket selection, **immediately before spawning the Developer subagent**
  (phase `'impl'` — TASK-100, mandatory; TASK-212 (2026-08-13 human decision)
  retired both the `tdd` verification tier and the `'test'` loop phase that
  existed only to checkpoint it, so `'impl'` is now the phase for every
  ticket, not just non-tdd ones), after the Developer subagent returns, after
  the Reviewer subagent returns, and after ticket close. The pre-Developer-spawn
  write closes the gap between the fetch-phase checkpoint and the Developer's
  return — the longest phase in a ticket's lifecycle, where impl commits
  actually land; without it a mid-spawn crash resumes as in_progress+`'fetch'`
  and `resumePoint` falsely returns `'reset'` even though commits already
  landed. The checkpoint carries `current_ticket`,
  `phase`, `iteration`, `completed_this_run`, and `run_started_at`. `phase` is
  validated against `LOOP_PHASES` **before any I/O** (an invalid phase exits
  non-zero and touches nothing on disk); on success the fields are merged into
  the bundle's `loop_state` (preserving existing keys like
  `goal`/`maxIterations`) and `phase` is mapped onto `workflow_step` via
  `LOOP_PHASES`.

- **`loop-ctl.cjs resume-point --repo-root <repoRoot>`** (wraps
  `resumePoint({ bundle, tasks })`, pure and read-only) — reads the active
  bundle and full task list internally. Run at loop start, right after the
  lock is acquired (`commands/loop.md` Step 1.5):
  - `'none'` — no checkpoint evidence, or the recorded ticket is already
    `done`. Start the next iteration with the counters restored from
    `loop_state` when present (never reset to zero) — only `current_ticket`
    is absent/stale, not the run's progress.
  - `'reset'` — the recorded ticket is stranded (`in_progress` at a
    pre-commit phase, a status inconsistent with an active checkpoint, or a
    dangling ticket key). `iteration`, `completed_this_run`, and
    `run_started_at` are restored **verbatim** here too (TASK-100 — same
    restore contract as `'resume'`/`'none'`), so the run's counters do not
    silently reset just because this ticket was stranded. **Before
    discarding any work**, run `git log --oneline` and pipe it into
    `loop-ctl.cjs landed-commits --key <ticket-key>` (wraps
    `ticketHasLandedCommits`, `src/loop-checkpoint.js` — pure, takes the
    already-captured git-log string over stdin so it stays fast-tier
    testable without the CLI itself spawning git) to check it for commits
    referencing the ticket key. A landed commit despite a `'reset'` verdict
    means the checkpoint cadence itself
    missed a phase transition, not that the ticket is actually stranded — do
    NOT silently reset; treat it as a Gate 3-shaped ambiguity and surface the
    reason plus the matching commit(s) to the human instead of guessing
    whether to resume or discard. Only when `git log` shows no commits for
    the key does the protocol proceed: transition the ticket back to `todo`
    with an explanatory comment, then continue normal selection.
  - `'resume'` — `in_progress` at a post-commit phase, or `in_review`
    regardless of phase. Continue the recorded ticket at its recorded phase;
    `iteration`, `completed_this_run`, and `run_started_at` are restored
    **verbatim** from `loop_state` so `shouldStop` and `consolidationGate`
    ceilings survive the restart.

**Ordering is load-bearing:** for a newly selected ticket, always write the
`fetch`-phase checkpoint naming that ticket as `current_ticket` **before**
transitioning it to `in_progress` — never the other way around — because a
crash between the transition and the checkpoint write would leave
`loop_state.current_ticket` pointing at the previous ticket, `resumePoint`
returning `'none'`, and the new ticket stranded `in_progress` yet invisible.

`LOOP_PHASES` is the canonical phase → `workflow_step` mapping (identity map
onto the bundle enum):

| Phase | `workflow_step` |
|---|---|
| `idle` | `idle` |
| `fetch` | `fetch` |
| `research` | `research` |
| `test` | `test` |
| `impl` | `impl` |
| `review` | `review` |
| `update` | `update` |

This is also the canonical reference for the TASK-071 rule: any manual
orchestrator checkpoint write (loop or otherwise) must set `workflow_step` to
one of these enum-valid values — never a raw phase label that isn't a member
of the bundle's `workflow_step` enum.
