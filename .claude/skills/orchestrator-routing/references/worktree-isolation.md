<!-- Moved verbatim out of SKILL.md (TASK-270). Loaded on demand: SKILL.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see SKILL.md's trigger table. -->

## Worktree isolation for concurrent developer spawns (TASK-195)

TASK-191's pathspec-limited commit protocol (above, and `agents/developer.md`'s
"Git commit protocol" section) is a convention that removes the disjoint-file
sweep hazard but is compliance-dependent and structurally blind to same-path
collisions — see `knowledge/proposed/parallel-spawns-share-one-git-index.md`.
TASK-195 closes both gaps structurally, for the case where they matter most
(concurrent writers), by giving each concurrent spawn its own `git worktree`
via the `Agent` tool's `isolation: 'worktree'` option, instead of coordinating
access to one shared index.

**Primary vs backstop.** Worktree isolation is the **PRIMARY** control
whenever more than one `developer` subagent is spawned concurrently against
the same repo (concurrent WRITERS). TASK-191's pathspec protocol and mandatory
post-commit `git show --stat HEAD` check are **RETAINED as the BACKSTOP** —
always in force, every commit, regardless of isolation — for every other
case: single-agent runs, and any situation where isolation is unavailable, was
not used, or a spawn reverts to a shared tree for any reason. Do not remove
the pathspec protocol; it is still the only control in force when isolation
is not active.

**When to isolate:**
- **Concurrent writers → isolate.** Spawn each concurrent `developer` with
  `isolation: 'worktree'`. This is the whole point: it removes the shared
  index rather than coordinating access to it.
- **Single agent → do not isolate.** No contention exists; worktree setup
  (checkout time, disk) is pure cost with no corresponding benefit.
- **Read-only reviewers → do not isolate.** Reviewers never write, so they
  share the tree harmlessly — confirmed empirically: concurrent `reviewer`
  spawns ran against a shared tree with zero incident during the same drive
  that surfaced this ticket. Isolating a reviewer only adds setup cost.

**Assessment against TASK-191's three residual gaps** (compliance-dependence,
same-path invisibility, unverified verification — recorded here so it is not
relitigated per spawn):

| Gap | Worktree isolation |
|---|---|
| Compliance-dependence | CLOSED structurally — there is no shared index to corrupt, so even a plain `git add -A` inside one worktree cannot touch another's staged work |
| Same-path invisibility | CLOSED — a same-path collision surfaces as a visible merge conflict at handback (below), not a silent overwrite |
| Unverified verification | N/A — a structural mechanism needs no compliance check |

Serialization (`src/session-lock.js`) and a pre-commit hook were both
considered and rejected as the *primary* control: serialization is itself an
advisory, compliance-dependent lock (fails the first gap) and does nothing
about concurrent edits within one already-serialized commit window (fails the
second); a hook can enforce the pathspec form but cannot see a sibling's
working-tree content (fails the second). Neither is implemented for this
purpose; the pathspec protocol remains the backstop instead.

### Provisioning requirements — a worktree must be a usable environment (TASK-198)

TASK-195's first real use (2026-08-03) surfaced two provisioning defects that
four review rounds on `src/worktree-handback.js` could not have caught,
because neither is a defect in that module — both are properties of how the
worktree itself is created and populated, before any handback logic runs.

**1. Base ref.** Worktree isolation branches a new worktree from
`origin/<default-branch>` by default. This repo is worked local-first —
`origin/main` has been observed 63 commits and 5 days behind local `main` —
so an agent spawned into a worktree with no override can land on a checkout
that predates the very ticket it was asked to follow up on (files it was told
to edit do not exist yet; cited file:line references resolve to unrelated
code). **The fix is `.claude/settings.json`'s `"worktree": { "baseRef":
"head" }`** — a settings-file edit reserved for a human (or an
explicitly-authorized path); the Orchestrator/Developer is structurally
blocked from making it by the settings-file guard, and that guard is
correct. **Sensor:** `tests/worktree-baseref-setting.spec.js` (fast tier)
reads the repo's own committed `.claude/settings.json` and fails, naming the
exact edit, whenever `worktree.baseRef !== 'head'` — this is what catches a
regression (someone removing or overwriting the setting), not a test of the
harness's own config-driven behavior (that boundary is outside this repo's
testable surface).

**2. `node_modules`.** An isolated worktree's own `node_modules` directory
has been observed EMPTY. Node's parent-directory module-resolution fallback
still satisfies ordinary `import`s (the ancestor walk reaches the primary
checkout's real `node_modules`, since a worktree under `.claude/worktrees/`
is nested inside the primary repo tree) — which is what makes the empty
directory dangerous rather than obviously broken: most things appear to
work. Two things do not: (a) code that does a literal `fs` path lookup
against `<root>/node_modules/...` instead of real module resolution (fixed
in `tests/vitest-changed-algorithm-pin.spec.js` by switching to
`require.resolve`, which finds vitest via Node's own ancestor walk
regardless of provisioning state), and (b) `npm run build:plugin` — esbuild's
own dependency resolution does not necessarily replicate Node's ancestor
walk, so a build run with cwd inside a worktree can emit different bytes
than the same build run in the primary checkout, producing `dist-parity`
false-positive drift.

**Decision: link, don't reinstall.** The worktree's `node_modules` is linked
to the primary checkout's own — a directory junction on Windows, a symlink
on POSIX — via `src/worktree-provision.js`'s `provisionWorktreeNodeModules`
(`node scripts/provision-worktree.mjs <worktreePath>`). Rationale: near-instant,
no extra disk cost, and every build is byte-identical because it is
literally the same dependency tree, not a re-resolved copy of it. **Accepted
risk (stated, not implicit):** a worktree checked out at a commit with a
divergent `package.json`/`package-lock.json` would still use the primary
checkout's installed deps, which could be wrong for that commit — accepted
because agent worktrees created via `isolation: 'worktree'` are short-lived
branches off current HEAD, not long-running divergent checkouts, so the
dependency tree at HEAD and at the worktree's branch point are, by
construction, the same tree.

**Provisioning seam (stated plainly, not invented):** no code in this
repository runs automatically between `git worktree add` and a spawned
subagent's first tool call — that boundary is entirely inside the `Agent`
tool's own implementation (the harness, not this repo). `hooks/hooks.json`
wires no PostToolUse/worktree-creation hook, and none is added here — a hook
that never fires would look like coverage while providing none. Run
`node scripts/provision-worktree.mjs <worktreePath>` as the FIRST action
once a worktree-isolated spawn is known to exist, before relying on anything
built or resolved inside it.

**Sensor:** `tests/e2e/worktree-node-modules-provisioning.spec.js` exercises
the real junction/symlink side effects (creation, idempotent re-run, relink
over a stale or dangling link, refusal to clobber a real non-empty
directory) and locks the regression that matters — that after provisioning,
both a literal fs path lookup and real module resolution from inside the
worktree find the SAME package the primary checkout has, not an empty
shadow. The build-byte-parity symptom is covered by the existing
`tests/e2e/dist-parity.spec.js`, which is `REPO_ROOT`-relative and therefore
runs its own comparison correctly wherever it is invoked, including from
inside a provisioned worktree.

**Cache-only shadow directories are replaced, not refused (TASK-198 fix
round, MEDIUM-1).** A vitest run inside an unprovisioned worktree writes its
own cache (`.vite/`, `.vite-temp/`) into the empty shadow `node_modules`
before provisioning ever runs — observed live. Left unhandled, that turns a
realistic spawn ordering (one test run before the documented FIRST-action
provisioning step) into a permanent `E_NODE_MODULES_NONEMPTY` refusal
requiring a human to investigate and clear it by hand.
`provisionWorktreeNodeModules` recognizes a directory whose entries are
**entirely** drawn from a known cache-dir set (`.vite`, `.vite-temp`,
`.cache`) as safely replaceable (`replace-cache-only-dir`) and links over
it automatically; a directory containing anything else — even alongside a
known cache dir — still refuses, naming the cache-dir case in the error so
the reader knows what would have been handled automatically.

**Removal ordering — sever the link before disposal (TASK-198 fix round,
HIGH).** A provisioned worktree's `node_modules` is a junction/symlink
pointing at the PRIMARY checkout's real `node_modules`. That junction is
gitignored, so it is invisible to `git status --porcelain` — which means it
also passes every guard in `removeMergedWorktree` (merged-ness, branch
match, dirty check) on the ordinary happy path. Reproduced against real git:
a clean, merged, non-dirty worktree with such a junction still has the
PRIMARY's real `node_modules` **recursively emptied** by a plain, non-force
`git worktree remove` — git treats the whole worktree directory as
disposable and recurses THROUGH the junction into whatever it points at.
`removeMergedWorktree` now `lstat`s the worktree's `node_modules` immediately
before invoking `git worktree remove` and, if it is a symlink/junction,
unlinks it non-recursively first (`rmSync(recursive: false)` — the same
shape `provisionWorktreeNodeModules`'s `relink` action already uses).
Unconditional, not opt-in: removing a symlink/junction itself never touches
what it points at, so there is no data-loss risk to gate behind a manual
step. A real (non-link) `node_modules` at the TOP LEVEL — the worktree's
own, e.g. unprovisioned — is left alone; it belongs to the worktree being
disposed of, so `git worktree remove` deleting it along with the rest of the
tree is ordinarily correct. **Sensor:** `tests/e2e/git-worktree-handback.spec.js`'s
"HIGH (TASK-198 fix round)" block disposes of a provisioned worktree via
`removeMergedWorktree` and asserts the primary's real `node_modules`
content survives, plus a companion case for a junction pointing at a
non-primary (stale/wrong) target.

**Residual risk, not a live regression (TASK-198 deferral item 2,
MEDIUM-1):** the guard above only `lstat`s the TOP-LEVEL `node_modules` — it
does not descend. A real `node_modules` directory containing a NESTED
symlink/junction one level down would pass this guard untouched, and
`git worktree remove` would recurse through that nested link the same way it
recurses through a top-level one (reproduced by the reviewer). No path in
this framework currently creates that shape — `provisionWorktreeNodeModules`
only ever creates the top-level link, and this repo's own `npm install`
produces zero `node_modules` symlinks — which is why this is accepted as
residual rather than closed by descending into every entry on every
disposal.

**Verification:** `npm run test:all` must be green from both the primary
checkout and a provisioned worktree — this is the acceptance test for
provisioning as a whole, not any single sensor above.

### Handback protocol — how a worktree commit reaches the main line

A commit made inside a worktree is already in the repo — git worktrees share
ONE object database — sitting on that worktree's own branch. "Handback" is
therefore a `git merge`, performed by the **Orchestrator** after the spawned
agent returns, never by the spawned agent itself (it has no visibility into
siblings or the main line's current state). Merge, not rebase or
cherry-pick: a rebase would rewrite the branch's commit SHAs, invalidating any
hand-off report that already names them; cherry-pick risks silently dropping
commits if the wrong range is named. Use `src/worktree-handback.js`'s
`mergeWorktreeBranch({ repoRoot, branch, message })` (or the equivalent
`git merge --no-ff <branch>` by hand) — it merges the named branch into
whatever is currently checked out at `repoRoot`.

`mergeWorktreeBranch` refuses up front with `E_MERGE_IN_PROGRESS` if a merge
is already parked at `repoRoot` (checked via `MERGE_HEAD`) — proceeding would
misattribute that unrelated merge's conflicts to this handback and the abort
below would destroy whatever partial resolution exists in a merge this
function did not start.

**On conflict: surface, never auto-resolve.** `mergeWorktreeBranch` aborts the
merge (`git merge --abort`) the instant git reports a conflict and returns
`{ merged: false, conflict: true, conflictedFiles }` instead of resolving
anything. This is the load-bearing case: it is precisely the same-path
collision that used to be silent under the pathspec protocol alone, now made
**visible** instead of decided automatically. A silent auto-merge here would
reintroduce the exact defect this ticket closes. On a conflict result, STOP
and report to the Orchestrator (or the human) for adjudication — re-spawn the
losing agent against the now-merged tree, or resolve by hand. The main line is
left clean either way; the abort guarantees no half-merged state blocks
subsequent commits.

**Generated artifacts: a clean merge is not always a correct one (TASK-197).**
On 2026-08-03, TASK-193 (main tree) and TASK-189 (isolated worktree) both
branched off `d3c80c1` and both regenerated `dist/*.cjs` independently.
`mergeWorktreeBranch` reported `{ merged: true }` with **no conflict** — git
treats a generated bundle as ordinary text and spliced non-overlapping hunks
from the two DIFFERENT builds into one file. The result matched neither
build and was only caught by the unrelated `dist-parity` sensor (TASK-049);
had it not existed, a spliced bundle would have shipped. **A conflict would
have been the SAFE outcome here** — a successful textual merge of a
generated artifact is the dangerous one, precisely because it is silent.

`mergeWorktreeBranch` now refuses BEFORE attempting the merge, with
`E_GENERATED_ARTIFACT_BOTH_SIDES_MODIFIED`, whenever both the target
checkout and the incoming branch independently modified the same generated
artifact path since their common ancestor — converting the silent case into
the conflict it should have been (the same "abort, never resolve, hand back
to a human/Orchestrator" shape as the real-conflict case above, just
triggered earlier and without ever starting a merge at all). Of the three
options considered — (1) exclude generated paths from merges entirely and
always take the target side, (2) detect the collision and auto-rebuild plus
re-check parity as part of handback, (3) refuse outright — **option 3 was
chosen**: it matches this module's existing fail-closed, loud house style
(see the MODULE INVARIANT and the `E_NODE_MODULES_*` typed-refusal family in
`src/worktree-handback.js`), whereas option 2 would make a merge run a BUILD
as a side effect (new failure surface for a merge to inherit) and option 1
would silently discard whichever side's regeneration lost, the same "silent"
shape as the original defect, just relocated. **Cost:** a merge that used to
succeed automatically whenever both sides touched `dist/*.cjs` — the common
case whenever two developer spawns land in the same window and either
touched `bin/` or `src/` — is now REFUSED, and **the refusal is terminal for
automated handback of that branch**: rebuilding and calling
`mergeWorktreeBranch` again does NOT work (verified against real git) —
the merge base is unchanged by a rebuild, so the target's own already-
committed `dist/` modification since that base still exists, and the
function refuses again, unconditionally, for the same branch. There is no
retry loop through this function. The only way out is a manual `git merge`
of the source changes (resolving the generated-path conflict however is
appropriate, or taking one side and discarding the other's stale bytes),
then `npm run build:plugin` on the merged source tree, then `npm run
test:all`'s `dist-parity` check before committing.
**Residual, stated explicitly:** this module has no independent way to know
a path is "generated" — the set it checks
(`getGeneratedArtifactPaths` in `src/worktree-handback.js`) is derived
directly from `scripts/entrypoint-names.mjs`'s `ENTRYPOINT_NAMES` (a
zero-import data module `scripts/build-plugin.mjs` re-exports, so
`tests/e2e/dist-parity.spec.js` and this check both still read the same one
list of "what `dist/` contains" in this repo, not a second copy that can
drift — `build-plugin.mjs` itself is NOT importable from
`src/worktree-handback.js`, because it top-level-imports `esbuild`, a
devDependency absent from a real plugin install), and covers only this
repo's own `dist/` bundles — any other generated artifact, in this repo or
a consuming project, is unprotected. This is also a merge-time-only check:
it does not replace `dist-parity`, which still catches the case where only
one side rebuilt but the other side's *unmerged source* would have
produced different bytes had it been rebuilt too. And because a refusal is
terminal (above), **every refusal's practical consequence is that the
operator falls back to exactly this unprotected manual `git merge`
path** — not a rare escape hatch, but the only resolution this mitigation
leaves, carrying the full original silent-splice risk with no guard at
all. **Sensor:** `tests/e2e/git-worktree-handback.spec.js`'s
"AC1/AC3 (TASK-197)" block reproduces the defect against real git (two
branches independently "regenerating" the same `dist/<entrypoint>.cjs` in
non-overlapping regions, so a plain merge would succeed silently) and locks
the refusal, plus a companion case proving the check does not over-trigger
when only one side touched the path. The collision check itself fails
CLOSED, not open, per the module invariant: a `git merge-base` failure with
`branch` confirmed to exist (e.g. a transient spawn error, `EMFILE`, an
AV/indexer lock) throws `E_GIT_FAILED` rather than silently returning "no
collision" — that leg is distinct from `branch` simply not resolving at all
(a typo, checked first, independently, via the same three-valued
`git rev-parse --verify -q` probe `mergeWorktreeBranch` already uses for
`MERGE_HEAD`), which safely returns "no collision" because the real merge
attempt refuses on its own for that case (TASK-197 fix round, HIGH).

**Orphaned worktrees (agent died mid-work).** The `Agent` tool auto-removes a
worktree that is unchanged when its spawn ends normally. An orphan — a
worktree left behind with commits not yet merged, or uncommitted dirty state,
typically because the spawn crashed or was killed mid-work — needs explicit
handling: nothing sweeps it automatically. Use `src/worktree-handback.js`'s
`detectOrphanedWorktrees({ repoRoot, targetBranch })` to list every worktree
(other than the primary checkout) carrying unmerged commits or a dirty
working tree — including a dirty DETACHED worktree, reported with
`branch: null`, not skipped. Fails CLOSED on both legs rather than
under-reporting if git itself cannot answer: an unresolvable `targetBranch`
throws `E_GIT_FAILED` (the ahead-count leg), and a worktree whose own `git
status` fails — e.g. a corrupted per-worktree git-dir pointer or index, a
realistic crashed-agent artifact — is reported `dirty: true` rather than
treated as clean (the dirty leg; TASK-195 fix round 2, MEDIUM-2). Disposition
is always a deliberate Orchestrator/human decision, never automatic: merge the
recoverable work via `mergeWorktreeBranch` and then remove the worktree once
merged, or discard it explicitly if the work is not wanted.
`removeMergedWorktree({ repoRoot, worktreePath, branch, targetBranch })` is
the one safe-disposal helper offered — `targetBranch` is REQUIRED here (no
default; unlike `detectOrphanedWorktrees`, where `'HEAD'` remains the default
for a read-only report) because a destructive operation must not silently
bind to whatever the primary checkout happens to have checked out. It refuses
(throws) unless it can verify all of: the worktree's ACTUAL checked-out
branch matches `branch` (`E_WORKTREE_DETACHED` / `E_WORKTREE_BRANCH_MISMATCH`
— checked against `git worktree list --porcelain`, never the caller's claim
alone), that branch is fully merged into `targetBranch`
(`E_WORKTREE_UNMERGED`, and any git failure while checking fails CLOSED as
`E_GIT_FAILED` rather than reading as "0 unmerged"), and the working tree is
clean (`E_WORKTREE_DIRTY`). Caveat: gitignored untracked content is invisible
to this check (and to git's own removal machinery) and is silently discarded
on removal — "never discards unique work" does not cover gitignored content.

**Operational note — don't dispose immediately after a long in-worktree test
run (TASK-206).** Observed live during TASK-198's own close-gate
verification: `npm run test:all` ran inside a worktree (188 files, 105.89s),
and the very next `removeMergedWorktree` call threw `E_GIT_FAILED`
("Permission denied" unlinking the worktree root) — a lingering Windows
directory handle from the test run was still held seconds later. Before
disposing of a worktree that just ran a long test/build inside it: make sure
no process's cwd is still inside that worktree, and give a moment for handles
to settle before calling `removeMergedWorktree`. **Do not retry the removal
on failure** — a retry that succeeds on attempt two is a retry that raced
something, and this repo's house style is to keep that loud, not paper over
it (see `src/worktree-handback.js`'s "POST-CONDITION LEGIBILITY ON
E_GIT_FAILED" doc comment).

`git worktree remove` can also **partially complete** before failing: the
same incident showed git had already deregistered the worktree (`git
worktree list` showed only the primary) and emptied its contents before the
final root-directory unlink failed — a bare `E_GIT_FAILED` cannot be told
apart from a no-op, and "no-op" is the wrong assumption here. When
`removeMergedWorktree`'s final `git worktree remove` call fails, the thrown
error carries three fields, **all three-valued** (fix round, HIGH-1 /
MEDIUM-1 — an earlier version of this fix left two of them effectively
two-valued and silently folded a "could not tell" case into the benign
reading), so the caller reads the outcome instead of inferring it:
`err.worktreeRegistration` (`'registered' | 'deregistered' | 'unknown'` —
`'unknown'` if the post-failure re-check itself cannot answer, OR if
`worktreePath` can no longer be canonicalized to compare reliably against
git's own canonical-form paths, in which case a "no match" is not trustworthy
proof of `'deregistered'`), `err.worktreeDirectory` (`'present' | 'absent' |
'unknown'` — via `lstatSync`, never `existsSync`/`statSync`: those collapse
every non-ENOENT failure, e.g. an EPERM on the exact kind of Windows
handle-contention box this incident occurred on, to the same false-as-absent
reading), and `err.nodeModulesSever` (`'severed' | 'absent' |
'left-in-place'`, already known from the disposal guard above and reported
here too since it is what made the incident diagnosable at all — knowing the
sever ran before git failed is what let the Orchestrator conclude the primary
checkout was safe without inspecting it by hand). See
`src/worktree-handback.js`'s "POST-CONDITION LEGIBILITY ON E_GIT_FAILED" doc
comment for the full per-field rationale — not restated here. **Sensor:**
`tests/e2e/worktree-handback-partial-removal.spec.js` mocks `git worktree
remove` failing after deregistration and locks all three fields' values and
both independent `'unknown'` sources; forcing a real held Windows handle, or
a real non-ENOENT lstat/realpath failure, on demand is impractical, so this
reproduces the caller-visible contract the incident exposed, not the
OS-level trigger itself.

### Residual: same-path collisions are made visible, not resolved

Worktree isolation converts what TASK-191 left as a silent overwrite into a
visible merge conflict at handback. It does not decide the conflict — a
genuine same-path edit by two concurrent agents still requires human or
Orchestrator adjudication once it surfaces. This is an honest, accepted
residual, not a claim that same-path collisions are eliminated.
