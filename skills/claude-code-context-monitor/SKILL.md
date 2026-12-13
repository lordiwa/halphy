---
name: claude-code-context-monitor
description: >
  Load this skill when implementing context-window monitoring, auto-flush, or
  pause/resume logic in Claude Code. Covers the statusline JSON contract (token
  and percentage fields), the full hook-event catalogue and their absence of
  token data, the PreCompact/PostCompact/SessionStart(compact|clear) snapshot
  pattern, the HANDOFF.md snapshot recipe, and the go/no-go verdict for
  fully-automatic 35%-threshold flushing. Triggers: files named *context-monitor*,
  *autoflush*, *handoff*, *precompact*, or any code reading
  `.context_window.used_percentage` from statusline JSON.
---

# claude-code-context-monitor — Context Usage, Hooks, and Flush Design

## When to Use This Skill

Use when building or extending the context-autoflush feature shipped by the
halphy plugin (`context-monitor/` scripts), or any feature that reads
live context-window usage, detects a threshold, or orchestrates a
snapshot-clear-resume cycle inside Claude Code.

---

## 1. Context-Usage Measurement

### 1a. Statusline script (authoritative, live token data)

Claude Code pipes a JSON object to a statusline command on stdin after every
assistant message, after `/compact`, and when permission mode toggles.

Key fields (Claude Code >= v2.1.132):

```
context_window.total_input_tokens     — tokens currently in the window (input side)
context_window.total_output_tokens    — output tokens from the most recent turn
context_window.context_window_size    — max window size (200 000 or 1 000 000)
context_window.used_percentage        — pre-calculated %; input-only formula
context_window.remaining_percentage   — 100 - used_percentage
context_window.current_usage          — per-component breakdown (input_tokens,
                                        output_tokens, cache_creation_input_tokens,
                                        cache_read_input_tokens)
exceeds_200k_tokens                   — boolean; fixed 200 k threshold regardless
                                        of actual window size
```

`used_percentage` = (input_tokens + cache_creation_input_tokens +
                    cache_read_input_tokens) / context_window_size * 100

`current_usage` is `null` before the first API call and again immediately after
`/compact` until the next call repopulates it. Handle with `// 0` (jq) or `or 0`
(Python).

The statusline script CANNOT trigger actions (hooks/commands) — it is purely
display output.

### 1b. Hooks — token data availability

No hook event receives token counts or `used_percentage`. This is an open feature
request (GitHub issue #11008, unimplemented as of June 2026). Hook common input
fields are: `session_id`, `transcript_path`, `cwd`, `permission_mode`,
`hook_event_name`. No usage fields.

`agent_id`/`agent_type` (TASK-219 empirical verification, Claude Code
2.1.233, refined across two probe rounds): `agent_id` was present and
non-empty in every capture (26/26 in the latest sample). `agent_type` is NOT
always non-empty — a `SubagentStop` can fire with `agent_type: ""`. The
**stable, structural** finding (held across every probe round, independent
of sample size — this is the fact to design against, not a raw count):
every `SubagentStop` observed with an empty `agent_type` fired for an
`agent_id` that never had a matching `SubagentStart`. A raw fraction (e.g.
"N of M stops") is a moving target — the probe kept running and kept
capturing after the finding was first made, so any specific count recorded
here would already be stale by the time this file is read; if a count is
useful context, scope and date it explicitly (e.g. "4 of 15 SubagentStop
events in a 26-record sample captured 2026-08-15 during TASK-219") rather
than stating it as a system constant. Both fields are for subagents spawned
via the `Agent`/Task-spawn tool (both with and without an explicit `name`);
not tested for forked sessions or workflow-originated agents, so treat
`agent_id` as reliably *present* (key exists, non-empty) for tool-spawned
subagents specifically, but do NOT assume `agent_type`'s *value* is always a
real, non-empty type — code reading it must handle `""` as equivalent to
absent. `agent_type` returns the spawn's `name` when one was passed, and the
`subagent_type` only when it wasn't — it is not a trustworthy role
identifier on its own. See `src/subagent-log.js` (TASK-219) for a consumer
that normalizes both fields (and every other string field) to `null` when
empty, whitespace-only, or absent.

The complete hook-event catalogue with token-data verdict. **Matcher?**
(added TASK-219) records only what has actually been checked against real
Claude Code behavior or is directly documented elsewhere in this file —
`Unverified` means nobody has confirmed matcher support for that event in
this codebase, not that it lacks one:

| Hook event          | Fires on                        | Can block? | Token/context data? | Matcher? |
|---------------------|---------------------------------|------------|---------------------|----------|
| SessionStart        | startup, resume, clear, compact | No         | No                  | Yes — event-defined values (`startup\|resume\|clear\|compact`) |
| Setup               | init, maintenance               | No         | No                  | Unverified |
| SessionEnd          | clear, resume, logout, other    | No         | No                  | Unverified |
| UserPromptSubmit    | every user prompt               | Yes (exit 2)| No                 | Unverified |
| UserPromptExpansion | slash-command expansion         | Yes        | No                  | Unverified |
| Stop                | Claude finishes a turn          | Yes (exit 2)| No                 | No — inherited from §7, never independently verified; `claude doctor` accepting a matcher on Stop neither confirms nor rules out actual support |
| StopFailure         | API error ends a turn           | No         | No                  | Unverified |
| PreToolUse          | before each tool call           | Yes        | No                  | Unverified |
| PermissionRequest   | permission dialog appears       | Yes        | No                  | Unverified |
| PermissionDenied    | tool denied by auto classifier  | No         | No                  | Unverified |
| PostToolUse         | after tool succeeds             | No*        | No                  | Unverified |
| PostToolUseFailure  | after tool fails                | No         | No                  | Unverified |
| PostToolBatch       | after parallel batch resolves   | Yes        | No                  | Unverified |
| **PreCompact**      | **before compaction**           | **Yes (exit 2)**| **No**         | Yes — `"auto"` / `"manual"` |
| **PostCompact**     | **after compaction**            | **No**     | **No**              | Unverified |
| SubagentStart       | subagent's turn begins (per-TURN, not per-lifetime — a long-lived subagent re-fires this on every continuation message it receives, TASK-219 empirical) | No | No | Unverified |
| SubagentStop        | subagent's turn ends (per-TURN, not per-lifetime — same subagent, same `agent_id`, can accumulate many `SubagentStop` events across its life, TASK-219 empirical; see `state/README.md`'s "Granularity" note) | **Yes — deliberately NOT used** (TASK-219: exiting 2 keeps the subagent running instead of finishing, which cannot create the missing record and only makes the underlying problem worse; see `hooks/persist-subagent.mjs`, always exits 0) | No | Yes — matches against `agent_type` (TASK-219 empirical verification), but **fails open when `agent_type` is empty**: a matcher deliberately crafted to match nothing still fired for a payload where `agent_type` was `""` — a matcher is unreliable in both directions (misses agents spawned with a custom `name`, over-fires when `agent_type` is absent), reinforcing rather than weakening the decision not to use one here; the halphy hook is registered with no matcher so it fires unconditionally |
| TaskCreated/Completed| task lifecycle                 | Yes        | No                  | Unverified |
| TeammateIdle        | team agent idle                 | Yes        | No                  | Unverified |
| InstructionsLoaded  | CLAUDE.md loaded                | No         | No                  | Unverified |
| ConfigChange        | settings file changes           | Yes        | No                  | Unverified |
| FileChanged         | watched file changes            | No         | No                  | Unverified |
| CwdChanged          | working dir changes             | No         | No                  | Unverified |
| WorktreeCreate/Remove| worktree lifecycle             | Yes/No     | No                  | Unverified |
| MessageDisplay      | assistant text displayed        | No         | No                  | Unverified |
| Notification        | system notification             | No         | No                  | Unverified |
| Elicitation/Result  | MCP elicitation                 | Yes        | No                  | Unverified |

**PreCompact** fires with `matcher: "auto"` (automatic compaction) or
`"manual"` (`/compact` command). Its payload is the common fields only — no
token counts. It CAN block compaction by exiting 2, and it CAN write side
effects (e.g., snapshot to HANDOFF.md) before returning.

### 1c. Transcript JSONL parsing

Path: `~/.claude/projects/<project-slug>/<session-id>.jsonl`
(also exposed as `transcript_path` in statusline JSON and hook inputs).

Each line is a JSONL entry. Message entries contain `message.usage` with the
same Anthropic API usage fields (`input_tokens`, `output_tokens`,
`cache_creation_input_tokens`, `cache_read_input_tokens`). A script can tail
this file and compute a running total, but it will lag the live context state
(Claude Code's internal accounting may differ slightly) and requires the session
ID to locate the file.

---

## 2. Flush Trigger Mechanisms

### 2a. What hooks CAN do

- **PreCompact hook (exit 2):** blocks automatic compaction. Use this to
  intercept auto-compaction, write a HANDOFF.md snapshot, then let compaction
  proceed by returning 0, OR exit 2 to suppress compaction entirely.
- **Stop hook (exit 2 + reason):** blocks Claude from finishing a
  turn and injects a system-level message Claude reads. Can instruct Claude to
  write a snapshot file and then type `/clear`. This is model-driven, not
  deterministic — Claude decides whether to comply.
- **SessionStart(compact|clear) hook:** fires after compaction or `/clear`;
  can inject `additionalContext` or `initialUserMessage` to restore context
  from a snapshot.

### 2b. What hooks CANNOT do

- **No hook can programmatically invoke `/clear`.** Hooks are passive
  responders; they cannot issue interactive commands or session lifecycle
  operations.
- **No hook can call `/compact` on the model's behalf.** Same restriction.
- **No hook receives a ready usage percentage** (TASK-271: the Stop hook input does carry
  `transcript_path` and `context_window.context_window_size`, and the transcript's last
  main-thread assistant line carries `message.usage`, so a hook CAN compute the percentage itself).

### 2c. The shipped auto-flush design (TASK-271 — supersedes the statusline-bridge design)

The Claude desktop app NEVER runs the statusline, so the monitor no longer depends on it.

**Component A — Stop hook measures context itself** (`context-monitor/stop-hook.mjs`, `measure.mjs`).
Percent = tokens on the last non-sidechain assistant line of `transcript_path`
(`input + cache_read + cache_creation`) / `context_window.context_window_size`; a ready
`context_window.used_percentage` is preferred when present. At >= 35% it writes a checkpoint and
blocks ONCE per crossing (`decision: "block"`, `reason`; sentinel `.instructed-<id>`, exclusive-create,
`stop_hook_active` respected), re-arming when the combined reading drops below 35%. When it cannot measure and the
statusline left no evidence, it says so ONCE (`.unmeasured-<id>`, CU12) instead of going silent.

**Component B — checkpoint in the session bundle.** `state/sessions/<id>/context-checkpoint.json`
(separate file; hooks never write `session.json`): trigger, usage, `active_task`, `workflow_step`,
`handoff_summary`/`next_action` as they were, the last assistant message, `transcript_path`.
`pre-compact.mjs` (PreCompact) writes the same file before manual/auto compaction.

**Component C — read-back.** `checkpoint-restore.mjs` (SessionStart `startup|resume|clear|compact`)
injects the checkpoint as `additionalContext` only while the bundle's `handoff_summary` and `next_action` still equal
the checkpoint's copies AND the bundle's `updated_at` is not newer than the checkpoint: rewriting either field counts
as refreshed whether or not `updated_at` moves, so a stale copy is never proposed over a fresh handoff.

**Component D — statusline (CLI only, optional fallback).** Keeps the bar and writes `.pct-<id>` and
`.flush-<id>`. The Stop hook takes the HIGHER of its own measurement and `.pct-<id>` (the Stop input's
`context_window_size` can exceed the real window, e.g. 1,000,000 vs ~400K: own 19% vs statusline 47%), so the
pause also fires in the terminal; with only one available it uses that one, with neither it says CU12. A `.pct-<id>`
older than the transcript's last write by more than 2 minutes is stale: never used to pause, and (when it is >= 35%
and the own reading is below) the hook does nothing, neither notifying nor re-arming; with no own measurement it counts
as absent (the `.flush` armed value if present, else CU12). `pre-compact.mjs` deletes `.pct`/`.flush` (`.instructed` stays; the Stop hook releases it at the next reading below 35%) (`session-start.mjs` is not wired under the plugin).
The checkpoint's `source` records which reading decided (`own` or `statusline`; `context_window_size` is null for the latter).

**Wiring:** the plugin's `hooks/hooks.json` wires Stop, PreCompact and the SessionStart restore.
Consumer projects where `init` also wrote a Stop entry do not double-notify (atomic sentinel claim).
The legacy `session-start.mjs` still clears sentinels and restores a `HANDOFF.md` if one exists;
nothing writes HANDOFF.md any more.

---

## 3. Go/No-Go Verdict

> **Historical (pre-TASK-271):** the verdict below assumed no hook can see usage; see §2c for the current design.

**TRUE fully-automatic 35%-flush is NOT achievable today.**

Reason: No hook receives token/usage data, so no hook can detect the 35%
threshold deterministically. The gap requires the model (Claude) to cooperate
when the Stop hook instructs it to flush — this is model-driven, not
deterministic.

**What IS achievable (closest feasible design):**

| Component | Automatable? | Mechanism |
|-----------|-------------|-----------|
| Display % in statusline | Yes, fully | `context_window.used_percentage` |
| Color-code at 35% threshold | Yes, fully | statusline script threshold |
| Write flag file at 35% | Yes, fully | statusline script side-effect |
| Detect flag file at turn end | Yes, fully | Stop hook reads file |
| Write HANDOFF.md snapshot | Yes, via model | Stop hook injects instruction |
| Execute `/clear` | No (model-driven) | Stop hook instructs Claude; model must type it |
| Restore HANDOFF.md after `/clear` | Yes, fully | SessionStart(clear|compact) hook |

**Closest feasible design summary:** Semi-automatic. The threshold detection
and HANDOFF.md snapshot are reliable. The `/clear` execution requires Claude
to follow the hook's instruction, which it reliably does but is not 100%
deterministic. In practice this is one-keystroke or zero-keystroke for the
user in the modal sense: the model types `/clear` without user intervention
if it follows the hook instruction.

---

## 4. HANDOFF.md Snapshot Recipe

Minimal fields for a snapshot that restores context across `/clear`:

```markdown
# HANDOFF.md — Context Snapshot
**Flushed at:** <ISO timestamp>
**Session:** <session_id>
**Context at flush:** <used_percentage>%

## Active Task
<ticket key, acceptance criteria summary>

## Current Progress
<what has been done since last flush>

## Open Questions
<unresolved items>

## Next Action
<exact next step for the resumed session>
```

The Stop hook's `reason` message instructs Claude to write this file. The
SessionStart hook re-injects it.

---

## 5. Shipped Script Contracts

### 5a. statusline.mjs

- Input: statusline JSON on stdin (includes `session_id`, `cwd`, `context_window`).
- Output: one-line color-coded bar + percentage to stdout.
- Side-effect (fallback evidence for the Stop hook): writes `.pct-<session_id>` (last %) and
  `.flush-<session_id>` when `used_percentage >= THRESHOLD`; removes `.flush` and `.instructed`
  when usage drops below.

### 5b. stop-hook.mjs

- Input: hook JSON on stdin (`session_id`, `cwd`, `transcript_path`, `context_window`, `stop_hook_active`).
- Output (>= 35%, first time this crossing): `{ "decision": "block", "reason": "<notice>" }`;
  **`reason` is the correct field**; `additionalContext` is silently ignored by Stop.
- Output (cannot measure, no statusline evidence, first time): the same shape, saying context is NOT being monitored (CU12).
- Output (below threshold, already notified, or `stop_hook_active`): exit 0 silently.
- Side-effects: `<root>/.claude/context-monitor/.instructed-<id>` / `.unmeasured-<id>` (exclusive-create) and
  `context-checkpoint.json` in the active bundle. Session ids are sanitized; `<root>` is CLAUDE_PROJECT_DIR
  (whenever it holds `state/session.json`, wherever cwd is), else the nearest ancestor holding `state/session.json`, else cwd.

### 5c. session-start.mjs

- Input: hook JSON on stdin (includes `session_id`, `cwd`).
- Matcher: `clear|compact`
- Output (HANDOFF.md exists):
  ```json
  {
    "hookSpecificOutput": {
      "hookEventName": "SessionStart",
      "additionalContext": "A HANDOFF.md snapshot was found..."
    }
  }
  ```
  **`hookSpecificOutput` envelope is required**; bare top-level `additionalContext`
  is silently ignored by Claude Code for SessionStart.
- Output (no HANDOFF.md): exit 0 silently.
- Side-effect: removes both sentinels from `<cwd>/.claude/context-monitor/`.

### 5d. usage.mjs

Pure functions (no I/O) imported by the three scripts above:
- `THRESHOLD` — 35 (the only magic number)
- `readUsagePercent(data)` — extracts `context_window.used_percentage`
- `shouldFlush(percent, alreadyFlagged)` — pure decision
- `armedFlagName(sessionId)` — returns `.flush-<id>`
- `instructedFlagName(sessionId)` — returns `.instructed-<id>`

---

## 6. Sentinel Location Design

All scripts resolve sentinels from the project `cwd` (read off their stdin JSON),
NOT from `__dirname`. This is the **relocation-safety** requirement:

- `__dirname` would point to the plugin directory (shared across all projects,
  potentially read-only after installation).
- `cwd` points to the consuming project's working directory, which is always
  writable and project-scoped.

Sentinel directory: `<cwd>/.claude/context-monitor/`
This directory is created on demand (no pre-requisite setup).

---

## 7. Settings.json Scaffold (init-project)

The `init-project` scaffold writes/merges `.claude/settings.json` with these
entries (deep-merge, never clobbers pre-existing keys or hooks). **The
hooks.Stop/SessionStart entries use the documented NESTED shape** (TASK-210)
— the command lives inside a `hooks: [...]` array, never directly on the
matcher-group element. Per the official hooks reference: "You cannot place a
handler directly on the matcher group. Handlers must nest inside the hooks
array." A flat `{ "type": "command", "command": ... }` sitting directly on
the array element is invalid settings — `claude doctor` rejects it
(`hooks.Stop.0.hooks: Expected array, but received undefined`) and the hook
never fires. `statusLine` is a *different*, unrelated settings key with a
different (flat, genuinely-honoured) shape — it is not part of the hooks
schema and stays flat.

<!-- SETTINGS-SCAFFOLD-EXAMPLE:START -->
```json
{
  "statusLine": {
    "type": "command",
    "command": "node \"<ABSOLUTE_PLUGIN_ROOT>/context-monitor/statusline.mjs\""
  },
  "hooks": {
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"<ABSOLUTE_PLUGIN_ROOT>/context-monitor/stop-hook.mjs\""
          }
        ]
      }
    ],
    "SessionStart": [
      {
        "matcher": "clear|compact",
        "hooks": [
          {
            "type": "command",
            "command": "node \"<ABSOLUTE_PLUGIN_ROOT>/context-monitor/session-start.mjs\""
          }
        ]
      }
    ]
  }
}
```
<!-- SETTINGS-SCAFFOLD-EXAMPLE:END -->

Note `Stop` carries no `matcher` key at all — Stop does not support one.
`SessionStart` does, and keeps `matcher: "clear|compact"`.

Projects initialized before this fix carry the old flat shape on disk. They
are migrated automatically, with no user action required, by
`context-monitor/settings-migrate.mjs` — a plugin-level `SessionStart` hook
(registered in `hooks/hooks.json` alongside `repin.mjs`) that rewrites any
legacy flat entry to the nested shape in place on the very next session. See
`src/claude-settings.js`'s `migrateContextMonitorShape` / `mergeContextMonitorSettings`
for the pure migration logic.

`<ABSOLUTE_PLUGIN_ROOT>` is resolved at init time from:
```js
process.env.CLAUDE_PLUGIN_ROOT ?? resolve(fileURLToPath(import.meta.url), '../..')
```
The literal absolute path is baked in — `${CLAUDE_PLUGIN_ROOT}` is NOT
expanded in project-level `settings.json` (see `claude-code-plugin-path-resolution`
skill for the full rationale).

---

## Best Practices

- **Do** use `used_percentage` directly — it is pre-calculated and accurate as
  of Claude Code v2.1.132+. Before v2.1.132, `total_input_tokens` was
  cumulative (not current); check version if deploying on older installs.
- **Do** write the flag file atomically (temp + rename) to avoid race
  conditions on Windows (see `windows-atomic-rename-not-truly-atomic` KB entry).
- **Do** scope the flag file to `session_id` so concurrent sessions don't
  interfere.
- **Do not** rely on PreCompact alone for 35% detection — it fires only when
  Claude Code decides to compact (typically much later than 35%).
- **Do not** use PostToolUse for threshold checking — it fires per tool call,
  not per turn, and does not have token data.
- **Do not** use `exceeds_200k_tokens` as the threshold signal — it is a hard
  200 k boolean, not configurable.

---

## Common Pitfalls

- **`current_usage` is null after `/compact`:** guard with `|| 0` before the
  next API call repopulates it.
- **Statusline fires on events, not on a timer:** during long tool-only turns,
  the statusline may not update. Set `refreshInterval: 5` in settings to poll.
- **Stop hook always blocking:** gate the `"block"` decision on the flag file
  existence. A hook that unconditionally returns block creates an infinite loop.
- **Hook not firing:** check `disableAllHooks: false` in settings. The statusline
  is also disabled when `disableAllHooks: true`.
- **`reason` vs `additionalContext`:** Stop hook uses `{ decision, reason }`.
  SessionStart uses `hookSpecificOutput.additionalContext`. These are NOT
  interchangeable — using the wrong field causes silent no-ops.

---

## References

- [Statusline docs](https://code.claude.com/docs/en/statusline) — full JSON schema and field descriptions.
- [Hooks reference](https://code.claude.com/docs/en/hooks) — all hook events, input contracts, output contracts.
- [GitHub issue #11008](https://github.com/anthropics/claude-code/issues/11008) — open request to add token data to hook inputs (unimplemented).
- [GitHub issue #13783](https://github.com/anthropics/claude-code/issues/13783) — bug: statusline `context_window` pre-v2.1.132 was cumulative, not current.
- [Context handoff repo](https://github.com/who96/claude-code-context-handoff) — community PreCompact+SessionStart snapshot pattern.

---

## Provenance

- **Authored by:** Developer subagent on behalf of ticket `TASK-008`.
- **Primary sources:**
  - https://code.claude.com/docs/en/statusline
  - https://code.claude.com/docs/en/hooks
  - https://github.com/anthropics/claude-code/issues/11008
  - https://github.com/anthropics/claude-code/issues/13783
  - https://github.com/who96/claude-code-context-handoff
- **Last verified:** 2026-06-17.
- **TASK-219 update (2026-08-15):** `agent_id`/`agent_type` presence and the
  SubagentStop matcher/block-vs-persist findings (§1b) are empirical, against
  Claude Code 2.1.233, captured live via a real hook probe (not from docs) —
  see `src/subagent-log.js` and `state/README.md`'s "Subagent result
  persistence" section for the consumer built on these findings.
