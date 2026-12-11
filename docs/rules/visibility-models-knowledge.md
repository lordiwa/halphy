<!-- Moved verbatim out of CLAUDE.md (TASK-272). Loaded on demand: CLAUDE.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see CLAUDE.md's trigger table. -->

## Live visibility while work is in flight (TASK-214)

"Where can I go to see what you're doing right now" has one concrete answer, available before a single commit exists:

- **`state/sessions/<active_session_id>/session.json`** — `workflow_step`, `active_task`, `handoff_summary`, `next_action`: the state of the current cycle. This is the RESUME FIRST bundle described above, and it exists as soon as a session starts, not only once work finishes.
- **`state/sessions/<active_session_id>/subagent-log.jsonl`** — what every subagent actually returned, `last_assistant_message` in full, written by the `SubagentStop` hook (TASK-219; see `state/README.md`'s "Subagent result persistence" section) without the Orchestrator doing anything. Two caveats, both load-bearing:
  1. This file is git-ignored (`state/sessions/**/subagent-log.jsonl` in `.gitignore`, confirmable with `git check-ignore -v`) — it is local to the machine that ran the session and never travels with the repo.
  2. Its `ticket` field is attributed at SPAWN time since TASK-228 (the agentId the `Agent` tool returns equals the `agent_id` in the SubagentStop payload — measured 15/15). After each spawn the Orchestrator runs `node bin/init.js --record-spawn <agentId> <ticket>` (plugin: `dist/init.cjs`), which stores the pair in `state/sessions/<id>/spawn-tickets.json` (git-ignored); the hook then writes `ticket: <ticket>` with `ticket_source: "spawn"` for EVERY turn of that agent_id, even while `active_task` points at another ticket. A stop with no recorded pair (or a missing/corrupt pairs file) falls back to the bundle's `active_task` (`resolveActiveTicket`; `loop_state.current_ticket` only in `loop` mode; else `ticket: null`) and is labelled `ticket_source: "active_task-at-stop"` — "which ticket the Orchestrator was driving," NOT "what the subagent worked on," so `node bin/audit-reviewer-verdict.js` treats it as untrusted (`unverifiable` / `untrusted-attribution`, never a verdict). Attribution is never inferred by time. Records written before TASK-228 have no `ticket_source` and are judged as before; they are not re-attributed. **Forgetting `--record-spawn` is the one way this still degrades** to the old behavior (labelled, so it is visible).
- **The kanban board (`/halphy:task-status`)** is the view of TICKETS, not of work in flight — it shows what's `todo`/`in_progress`/`done`, never what a subagent is doing this minute. Do not confuse the two.

The correlative obligation: the Orchestrator updates the bundle's `session.json` at every transition (see the Workflow steps above). If it doesn't, the path above still exists but no longer reflects reality — that omission, not a missing artifact, is what makes the "always something to look at" promise fail in practice.

## Per-Agent Model Assignment

Each subagent declares its model in the `model:` frontmatter field of its agent definition file:

- **reviewer** → `fable` — the independent quality gate runs on **Fable 5**, the most capable model, regardless of the session's main model, so the gate stays on the strongest available model and gains model-diversity from the Opus-run orchestrator. Pinned via `PROJECT.md`'s `agent_models` map (`node bin/init.js --apply-models`). (History: TASK-042 had retired the `fable` pin to `inherit` while Fable 5 was unavailable to this account; it is available again as of 2026-07-14, so the explicit pin was restored on human directive.)
- **developer** → `sonnet` — high-volume role (spawned once per ticket; every new test/spec/lock must be red-green planted per `agents/developer.md`, not just `tests-after` regression locks); Sonnet delivers strong coding capability at a lower cost tier.
- **researcher** → `sonnet` — also high-volume; Sonnet handles search synthesis and skill authoring well.
- **orchestrator** — no agent file; it runs as the main session thread and inherits whatever model the session is started with (Opus 4.8 in production). TASK-032 removed the orchestrator agent file — the role is the session itself, equipped with the orchestrator-routing skill.

**Canonical knob: `PROJECT.md`.**  The `agent_models` map in `PROJECT.md` frontmatter is the single source of truth for per-agent model overrides in a given project. To change the model for reviewer, developer, or researcher, edit the `agent_models` block in `PROJECT.md` and re-apply with `node bin/init.js --apply-models`. The `--apply-models` flag reads `PROJECT.md` and surgically patches only the `model:` frontmatter line of each mapped agent file (both `.claude/agents/` and the plugin-root `agents/` parity copies in the dev repo) without re-running the wizard or touching any other content.

Valid model aliases: `sonnet`, `opus`, `haiku`, `fable`, `inherit`. Full model IDs matching `/^claude-[a-z0-9-]+$/` (e.g. `claude-opus-4-5`) are also accepted. Invalid aliases or unknown agent names are rejected before any file is written.

Valid alias source: Claude Code sub-agents documentation (`model:` frontmatter field; accepted shorthands include `fable` and `sonnet`).

## Knowledge Sharing

- This file (`CLAUDE.md`) is the canonical source of team-wide guidelines. Update it whenever a workflow decision changes.
- Per-stack guidance lives in `.claude/skills/<stack-name>/SKILL.md` using progressive disclosure (lightweight frontmatter, deeper detail in `references/`).
- Persistent session transcripts should be configured via the SDK's `sessionStore` adapter so cross-session context is preserved.
- **Framework-only vs current-project skills:** `halphy-self-improve`, `halphy-adversarial-improve`, and `halphy-assimilate-skill` operate on the halphy framework repo itself and live in `.claude/skills/` only (never shipped to consumers); their `-current-project` counterparts (`halphy-self-improve-current-project`, `halphy-adversarial-improve-current-project`, `assimilate-current-project`) are the consumer-project entry points and ship at plugin-root `skills/`. The split is enforced at load time by `isFrameworkRepo` (`src/framework-context.js`) — see the orchestrator-routing skill's "Framework-only vs current-project skill variants" section (references/addon-packs.md) for the routing table.
