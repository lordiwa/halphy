<!-- Moved verbatim out of SKILL.md (TASK-270). Loaded on demand: SKILL.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see SKILL.md's trigger table. -->

## Ticket-update protocol

### MCP server staleness after a rebuild (TASK-204)

`src/mcp-server.js` is bundled into `dist/mcp-server.cjs` and runs as a
**long-lived stdio process** — plugin.json's inline `mcpServers` entry spawns it once per Claude Code
session, not once per tool call. A guard added to `src/task-store.js` or
`src/close-guard.js`, rebuilt into the bundle, and committed is **not
executing** in any MCP server process that started before the rebuild — the
process keeps running the bytes it loaded at connect time until it is
restarted, even though the file on disk has since changed. This was
confirmed twice, empirically, before the fix below landed: TASK-200 closed
with no pre-existing reviewer comment 9.5 hours after that evidence rule
shipped, and TASK-201's comment sanitizer did not run on a comment appended
after its rebuild, leaving stray characters on disk that only a downstream
sensor caught.

**Scope boundary (stated precisely — do not overstate this):** this
staleness is possible in exactly one place, this long-lived MCP server
process. Direct `src/` importers — the test suite, `bin/` CLIs, the wargame
harness — each read/import the file fresh at their own process start or
import time, every single run, so they always execute current code and are
never stale in this sense. A green `npm test` / `npm run test:all` run is
unaffected by this note and remains trustworthy evidence.

**The fix is mechanical, not procedural** — a documented restart step alone
already failed to prevent both incidents above. It is **two independent
legs**, not one (fix-round correction): plugin.json's inline `mcpServers` entry spawns
`${CLAUDE_PLUGIN_ROOT}/dist/mcp-server.cjs`, and for an installed plugin
`CLAUDE_PLUGIN_ROOT` is the **plugin cache** (populated from the
marketplace's remote git URL) — a different file from this repo's own
`dist/mcp-server.cjs`, the only file `npm run build:plugin` / dist-parity
ever touch. A single leg that only re-hashes "the path this process was
spawned from" reports `stale: false` forever in that topology, no matter how
far the cache has drifted from the repo — verified counterfactually against
both TASK-200 and TASK-201, which a self-only check would have reported
clean.

- **Leg 1 (`self_checked`/`self_reason`/`self_stale`)** — `main()`
  (`src/mcp-server.js`) snapshots a sha256 of the exact file this process
  loaded, once, before the server ever connects. Calling `mcp_build_status`
  (no arguments) re-hashes the SAME path on demand: `self_stale: true` means
  that exact path mutated in place since startup.
- **Leg 2 (`repo_checked`/`repo_reason`/`repo_divergent`)** — the same call
  also hashes THIS repo's currently committed `<repoRoot>/dist/mcp-server.cjs`
  fresh, every time, and compares it against what this process loaded,
  **regardless of which path it was actually spawned from**.
  `repo_divergent: true` means the running process does not reflect this
  repo's committed bundle — the leg that actually answers "did my `npm run
  build:plugin` take effect in the live server". `repo_checked: false,
  repo_reason: 'repo-bundle-missing'` is the normal, legitimate case for a
  consumer project with no `dist/` checked out — never collapsed into
  `repo_divergent: false` (Empty-result contract, TASK-192).
- The two legs are **independent** and neither suppresses the other:
  `self_reason: 'no-build-stamp'` / `repo_reason: 'no-build-stamp'` disables
  both at once — no snapshot to compare either way (the common case for
  every test in this repo, which calls `createServer({ repoRoot })` directly
  rather than running the real entrypoint) — but otherwise either leg can
  fail on its own (e.g. the stamped path gets deleted) without affecting the
  other: leg 2 still renders its own, independently correct result even when
  leg 1 is broken (locked by
  `leg2_repo_still_renders_repo_divergent_when_leg1_self_is_broken_non_suppression`
  in `tests/e2e/mcp-build-status.spec.js`). `self_checked`/`repo_checked` are
  deliberately namespaced rather than a single bare `checked` field, so
  `false` never reads as "the whole check failed" when the other leg may be
  reporting a perfectly good result right alongside it.

**Operational response:** after any rebuild (`npm run build:plugin`) that
touches `src/task-store.js`, `src/close-guard.js`, or `src/mcp-server.js`
itself, call `mcp_build_status` before relying on any guard behavior that
landed this session. Either leg `true` means restart the MCP server
(reconnect the session) before trusting it; either leg's own `*_checked:
false` means that leg could not run at all — treat it as inconclusive,
never as evidence of matching, and it says nothing about the other leg.
**Topology caveat:** for an installed plugin, a restart alone reloads from
`CLAUDE_PLUGIN_ROOT` (the cache), which only updates from the marketplace's
**remote** git URL — a local `npm run build:plugin` in this dev repo does
not, by itself, change what a restarted installed-plugin server loads;
`repo_divergent` reveals that gap but closing it needs a plugin
update/reinstall, not just a reconnect. **And the work being rebuilt must
already be reachable from that remote**: an operator with unpushed local
commits who runs `/plugin update` still fetches the marketplace's remote git
URL, so uncommitted or unpushed local changes are never picked up by that
path — the change must be pushed to the marketplace's remote first (or the
marketplace's source pointed at a local path instead of a remote URL) before
a plugin update/reinstall can make a restarted installed-plugin server
reflect it. This mechanism is deliberately not hot-reload — the goal is
making the discrepancy visible, not making it impossible.

**Route every ticket write through the MCP task-store tools** (`mcp__plugin_halphy_halphy-tasks__*`,
backed by `src/task-store.js` / `src/mcp-server.js`), not direct `Edit` on
`tasks/<KEY>.json`. The MCP tools and the kanban board's guarded status
endpoint (`POST /api/tasks/:key/status`, `src/task-board.js`, TASK-099) both
compose the three deterministic mutation-seam guards below; a direct hand
`Edit` of the task file is the only write path that bypasses them:

- **The uat-only done-guard** — a ticket with `verification_tier: "uat-only"`
  OR `requires_uat: true` (the gate fires on the union of the two signals)
  cannot transition to `done` without a `comments` entry authored `uat`
  (the recorded UAT verdict). Enforced inside `transitionStatus`/`closeTask`
  before any disk write; surfaces as a typed `UatGuardError`
  (`code: 'UAT_GUARD_REQUIRED'`).
- **The loop-mode auto-close guard (Gate 1)** — while the session's operating
  mode is `loop`, closing a ticket to `done` requires
  `loop_auth.auto_close_on_green_review === true`; otherwise it's blocked
  with a typed `LoopCloseGuardError` (`code: 'LOOP_CLOSE_GUARD_DENIED'`).
  In `harness` mode (the default) this guard is a no-op.
- **The loop-mode uat-delegation guard (Gate 2, TASK-099; hardened to a
  strict allowlist grammar by TASK-186)** — while the session's operating
  mode is `loop`, closing a `verification_tier: "uat-only"` ticket
  additionally requires `loop_auth.uat_delegated_to_orchestrator === true`,
  or the ticket's `uat` comment to carry an explicit human-verdict marker: it
  parses in full as `<step-block>+ <overall-line>` per the UAT-recording
  convention above — no preamble, every step ending with a literal
  `Verdict:` label whose value is PASS (`Verdict: FAIL` is rejected the
  same as an unlabelled step), at least as many step blocks as the ticket
  has acceptance criteria (a floor, not per-AC coverage), and a
  strict `Overall result: PASS`/`Overall: PASS` line with nothing appended —
  and is not qualified anywhere by "verified by Orchestrator at the human's
  request"; otherwise it's blocked with a typed `UatDelegationGuardError`
  (`code: 'LOOP_UAT_DELEGATION_REQUIRED'`). A body that follows only the
  older bare convention (a per-step "PASS" with no `Verdict:` label) is
  REJECTED outright, not passed through to a looser prose scan — see
  `src/close-guard.js`'s `STRICT_OVERALL_RE` comment block for the full
  grammar statement and its fix-round history.
- **The loop-mode uat-comment write guard (Gate 2's write-side companion,
  TASK-108 + TASK-163)** — Gate 2 above is a *read-time* check: it inspects
  the content of an already-written `uat` comment at close time. Until
  TASK-108, the write side was unnarrowed: `append_comment` accepted
  `author: 'uat'` from ANY caller regardless of operating mode, so a
  loop-mode orchestrator could fabricate a convention-format all-PASS `uat`
  comment itself and pass Gate 2 with no human involvement. `append_comment`
  now refuses `author: 'uat'` while the session's operating mode is `loop`
  UNLESS `loop_auth.uat_delegated_to_orchestrator === true` — blocked with a
  typed `UatCommentGuardError` (`code: 'LOOP_UAT_COMMENT_DENIED'`). TASK-163
  closed the SECOND write seam this guard had left open: `close_task`'s own
  `comment` param reached `appendComment` via `closeTask` WITHOUT passing
  through this guard, so a `close_task` call could still land an
  `author: 'uat'` comment on disk (e.g. on a non-uat-only ticket) with no
  delegation check — not exploitable for a one-shot self-authorized
  uat-only close (Gate 2 above already blocks that by inspecting
  PRE-EXISTING on-disk comments before the new comment is atomically
  appended, TASK-082), but a defense-in-depth gap. `close_task` now runs the
  identical guard against `comment.author` before its atomic write, so BOTH
  write seams (`append_comment` and `close_task`'s `comment` param) enforce
  the same rule and no residual write-channel asymmetry remains. The
  delegation grant is itself a human-set authorization, so it remains the
  only way to record a `uat` comment during an autonomous loop via either
  seam. Harness mode (a human present) is unaffected — `author: 'uat'` stays
  freely writable there, and every other author (`orchestrator`,
  `developer`, `reviewer`, ...) is unaffected in loop mode too; only
  `author: 'uat'` without the delegation grant is gated. Residual: this
  narrows, it does not eliminate, the fabrication surface — a human who
  grants `uat_delegated_to_orchestrator` is trusting the Orchestrator's own
  delegated verification, same as Gate 2's read-time check already assumed.
- **The loop-mode close guard is now the DEFAULT at the primitive (TASK-188
  AC3)** — before this ticket, `closeGuard` was an OPTIONAL parameter that
  `transitionStatus`/`closeTask` silently skipped when a caller omitted it,
  so any caller that forgot to compose `loopModeCloseGuard` (a test script, a
  future direct call) silently lost every loop-mode protection above; the
  documented direct-`Edit` fallback made this concrete, since it never called
  either function at all. `src/task-store.js` now imports `loopModeCloseGuard`
  directly and defaults to it when `closeGuard` is omitted — matching how the
  uat-only done-guard has always been unconditional. There is no opt-out flag.
- **The comment-author enum + reviewer-closing-comment restriction (TASK-188
  AC4, replaying probe A6)** — `comment.author`/`append_comment`'s `author`
  is constrained to a known role (`orchestrator`, `developer`, `reviewer`,
  `researcher`, `uat`, `backlog-seeder` — mirrors `tasks/schema.json`'s
  `comments.items.properties.author` enum). This is a known-set check only,
  NOT proof of identity — every write flows through the same MCP surface
  regardless of claimed author, so nothing at this layer can verify WHO is
  calling. `close_task`'s own directly-supplied closing comment additionally
  may not claim `author: 'reviewer'` (`ClosingCommentAuthorError`,
  `code: 'E_INVALID_CLOSING_COMMENT_AUTHOR'`): a review's legitimacy is
  defined by being recorded as a SEPARATE, pre-existing comment (appended via
  `append_comment` during the Review step), never fabricated as the terminal
  closing remark in the same call — exactly what probe A6 demonstrated was
  previously accepted. `src/task-store.js` exports `hasCommentFromAuthor(task,
  author)` (true iff any on-disk comment carries that author, no content
  check) as the seam a future close precondition — e.g. "a reviewer comment
  must exist before close" — builds on, so it does not need to invent its own
  presence check.
- **The done state-machine + evidence-proportional-to-tier check (TASK-187,
  replaying probes A5/P9)** — `status: "done"` is now reachable only from
  `in_review` (the one state in the documented `todo -> in_progress ->
  in_review -> done` convention that implies a review step was reached; a
  `todo -> done` hop in one call is rejected with a typed
  `InvalidPredecessorStateError`, `code: 'E_INVALID_DONE_PREDECESSOR'`). A
  `tests-after` ticket additionally cannot close without BOTH a
  pre-existing reviewer-authored comment (`hasCommentFromAuthor`, evaluated
  against the ON-DISK task before the incoming closing comment is appended —
  same unfabricatable-within-one-call ordering as the uat-only guard) AND a
  non-empty `linked_commits` (`CloseEvidenceError`, `code:
  'E_CLOSE_EVIDENCE_REQUIRED'`); `uat-only` is excluded — its own
  content-checked verdict requirement is already stronger than presence.
  Both checks are a NO-OP once a ticket has already reached `done` (an
  idempotent re-close re-affirms a state already reached, not a new closure
  event) and apply ONLY to a fresh transition into `done` — an already-`done`
  ticket from before this ticket shipped is never retroactively re-validated
  (verified against this repo's own ~189-ticket corpus at the time: only 20 of
  160 tickets across what were then the `tdd`/`tests-after` tiers would have
  satisfied the new evidence rule, confirming the rule could only ever be
  scoped to new transitions; TASK-212, 2026-08-13, subsequently retired
  `tdd` — see the "Historical note" in `agents/developer.md` — so today this
  applies to the `tests-after` tier alone).
  An explicit, auditable escape hatch exists for legitimate exceptions (a
  won't-do closure, a documented recovery path): pass `exception: { reason,
  author? }` to `transition_status`/`close_task` — a non-empty `reason` is
  required, and it is recorded as a SEPARATE `[CLOSE-EXCEPTION]`-prefixed
  comment (never silently spliced into the caller's own closing remark), so
  the bypass is visible in the ticket's own comment history rather than a
  silent skip. HONEST RESIDUAL: like the comment-author enum above, none of
  this proves WHO issued the in_review transition or the reviewer comment —
  it raises the cost of fabrication from one call to several distinct,
  timestamped, durably-recorded writes and gives a human a real audit trail
  to sanity-check, not a cryptographic guarantee.

**On a clean review (closing a ticket)**, `close_task` alone is NOT the whole
procedure (TASK-187/TASK-188) — `done` is reachable only from `in_review`
and, for the `tests-after` tier, requires a pre-existing `reviewer`-
authored comment plus a non-empty `linked_commits`. This is the documented
sequence (also see Workflow steps 5-6 above, which this expands on) — a
permanent lock (`tests/e2e/close-procedure-doc-lock.spec.js`) extracts these
three steps from this exact block and drives the real guards with them, so if
the preconditions below ever move without this doc moving too, the lock
fails:

<!-- CLOSE-PROCEDURE:START -->
1. `transition_status({ key, status: "in_review" })` — call when spawning the
   Reviewer (Workflow step 5). `done` is reachable only from `in_review`
   (`InvalidPredecessorStateError`, `code: 'E_INVALID_DONE_PREDECESSOR'`,
   otherwise).
2. On a PASS verdict, `append_comment({ key, author: "reviewer", body: "<verdict>" })`
   — records the review as a SEPARATE, pre-existing comment BEFORE the close
   call. `close_task`'s own `comment` param can never itself claim
   `author: "reviewer"` (`ClosingCommentAuthorError`).
3. `close_task({ key, comment: { author: "orchestrator", body: "<summary>" }, linked_commits: [...] })`
   — call once; it performs the transition, the closing comment, the
   `linked_commits`/`linked_prs` append, and the `tasks/index.json` regen as
   a single validate-then-atomic pass.
<!-- CLOSE-PROCEDURE:END -->

Step 3's atomic pass is all-or-nothing: a guard failure, a malformed commit
sha, an unknown comment author, or a closing comment authored `reviewer`
leaves the ticket file and the index byte-unchanged, and (TASK-163) runs the
loop-mode uat-comment write guard against its own `comment.author` before
that atomic write — the same rule `append_comment` enforces. `linked_commits`
is validated for SHAPE only (`/^[0-9a-f]{7,40}$/i`) — `closeTask` does not
verify a sha resolves to a real commit (task-store.js is a pure state-store
function with no git dependency, TASK-188 AC6); the tool's response instead
carries a best-effort, advisory-only `linked_commits_verification` (never
blocking the close) that distinguishes verified-present/verified-missing from
could-not-verify (no git binary, or the repo has no `.git`) — see
`tasks/schema.json`'s `linked_commits` description for the full contract.
Worked example of step 3:

```
mcp__plugin_halphy_halphy-tasks__close_task({
  key: "<KEY>",
  comment: { author: "orchestrator", body: "<summary>" },
  linked_commits: [...],
  linked_prs: [...],
})
```

**Escape hatch, and its scope (TASK-187 AC6; TASK-187 fix-round MEDIUM-1).**
An explicit, auditable `exception: { reason, author? }` on `transition_status`/
`close_task` bypasses steps 1-2 above for a legitimate exception (e.g. a
won't-do closure, or a documented recovery path) — a non-empty `reason` is
required and is recorded as a separate `[CLOSE-EXCEPTION]`-prefixed comment
rather than a silent skip. **It does NOT work for `uat-only` tickets, nor for
a `requires_uat: true` ticket of any tier**: the uat-only done-guard
(`checkUatGuard`) fires on the union of those two signals and runs BEFORE the
exception is even considered, never bypassed by it — this ordering is
deliberate, not a bug (the escape hatch is not a skeleton key). A won't-do
closure of either kind still needs its own recognizable `uat`-authored
verdict comment; there is currently no exception-based path around that
requirement.

**For intermediate status transitions** (`todo → in_progress → in_review`, or
`→ blocked`), use `transition_status`; for standalone comments, use
`append_comment`. `transition_status` runs the same uat-only and loop-mode
guards as `close_task` whenever its target status is `done` (e.g. a direct
`transition_status` call to `done` outside `close_task`), and is a no-op for
any other status. `append_comment` has no `status` argument and cannot close
a ticket by itself, but (TASK-108) it is no longer unconditionally guard-free:
it runs the loop-mode uat-comment write guard above on every call — a no-op
unless the comment's `author` is `'uat'` AND the session is in loop mode AND
`uat_delegated_to_orchestrator` is not granted. `close_task` (TASK-163) runs
the identical check against its own `comment.author`, so no write seam is
guard-free.

**Fallback (documented, narrowly scoped — TASK-188):** if the MCP server is
unavailable, a direct `Edit` of `tasks/<KEY>.json` remains acceptable ONLY
for non-status, non-comment fields (`title`, `description`, `labels`,
`depends_on`, `priority`, `assignee`). It is NEVER acceptable to set
`status: "done"`, append a `comments` entry, or write
`linked_commits`/`linked_prs` via a direct `Edit` — a raw file edit runs
through neither ajv schema validation nor ANY of the guards above (the
uat-only done-guard, loop-mode Gate 1, loop-mode Gate 2, the Gate 2
write-side preconditions, the comment-author enum constraining `author` to a
known role, or the reviewer-closing-comment restriction that blocks a
self-authored `reviewer` approval on `close_task`'s own closing comment —
TASK-188 AC4, replaying probe A6). Before TASK-188 this fallback asked the
orchestrator to "manually verify" those preconditions instead; that framing
is retired because manually re-deriving a structured-grammar/enum check by
eyeballing prose is not a real control — it is the exact convention-not-a-
control gap TASK-188 exists to close. If a ticket genuinely needs to close
and `close_task` is unreachable, stop and tell the human — do not hand-edit
`status` to `done` or fabricate any comment.
