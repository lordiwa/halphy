# Prompt audit: Claude Code configuration for H:\halphy (2026-12-11)

Project root: `H:/halphy` (it holds its own `.git` directory). Read-only audit; no file in the project was edited. The proposed diff is at the end of this file.

## Assumptions (Step 0)

- **Scope.** The Claude Code configuration that loads into sessions in this project, as the request lists it:
  - `CLAUDE.md` and `AGENTS.md` in the project root. No `CLAUDE.local.md` exists. No nested `CLAUDE.md`/`AGENTS.md` exists outside `node_modules` and `.claude/worktrees/`. No ancestor file exists (`H:/CLAUDE.md`, `H:/AGENTS.md`, `H:/.claude` are all absent). `CLAUDE.md` has no `@`-imports.
  - `.claude/CLAUDE.md` and `.claude/AGENTS.md`: absent.
  - `.claude/agents/*.md` (4), `.claude/skills/*/SKILL.md` (20) and their `references/*.md` (16), `.claude/shared/*.md` (2, read on demand by the agent files). There is no `.claude/rules/`, `.claude/commands/` or `.claude/output-styles/`.
  - `~/.claude/CLAUDE.md`: absent. `~/.claude/{rules,commands,agents,output-styles}`: absent. `~/.claude/skills/` holds only a synced manifest, no `SKILL.md`. No managed-policy `CLAUDE.md` was found at `C:/ProgramData/ClaudeCode/CLAUDE.md` or `C:/Program Files/ClaudeCode/CLAUDE.md`.
  - Installed plugins (`~/.claude/plugins/installed_plugins.json`): `halphy@halphy-marketplace` 0.25.0 and `wrecker@wrecker-marketplace` 0.2.1. Reported on below; no edits proposed.
  - **`docs/rules/*.md` (9 files): audited.** They are not imported; `CLAUDE.md`'s trigger table tells the model to Read them before the named situation. The guide counts on-demand text of the same kind (a skill's `references/` files) as prompt surface, and a conflict check between `CLAUDE.md` and the rules it points at needs them, so they are in scope.
  - **Skipped:** `.claude/worktrees/` (other sessions' checkouts, per the request); `.claude/settings.json`, `.claude/settings.local.json`, `~/.claude/settings.json`, `.mcp.json`, `~/.claude.json`, `~/.claude/.credentials.json` (not prompt text; may hold secrets); `.claude/skills/*/scripts/` and `ui-ux-pro-max/data/*.csv` (code and data, not prompt text). The plugin-root copies `agents/`, `skills/`, `commands/` in this repo are the halphy plugin's source; they do not load from there, but several are byte-identical mirrors held equal by parity tests, so the diff notes where each hunk must be repeated.
  - No symbolic links were found in the project (`find . ( -name .git -o -name node_modules ) -prune -o -type l -print` printed nothing).
- **AGENTS.md.** Audited because the request lists it. `CLAUDE.md` does not import it; whether Claude Code reads it on its own depends on the Claude Code version, so its findings matter most for any other agent that reads `AGENTS.md`.
- **Target models.** Main session (orchestrator), `CLAUDE.md`, `AGENTS.md`, skills, `docs/rules/`: **Claude Opus 5.5** (named in the request). Files that pin their own model are audited against that model: `.claude/agents/developer.md` and `researcher.md` (`model: sonnet`) against **Claude Sonnet 5.5**, assuming the alias resolves to the current Sonnet; `.claude/agents/reviewer.md` (`model: fable`) against **Claude Fable 5.2**, same assumption; `security-reviewer.md` (`model: inherit`) against Claude Opus 5.5.
- **Git history.** Available. The safety checks passed (no links under `.git`, no `commondir`/`alternates`, no `.mailmap`, no include/mailmap/worktreeconfig keys; git 2.56.1). `blame`/`log` were run in the guide's prescribed form, except for one early `git log -- AGENTS.md` run without the `GIT_DIR`/`-c` prefix; it printed only two commit subjects.
- **Searches.** Content searches used the Grep tool (ripgrep, which honours `.gitignore`) and the shell's `grep` on named files. A `.gitignore`d prompt file would not have been seen.
- .env files, credential files, private keys, and a coding agent's settings and MCP files are outside this audit, so a prompt or model ID kept in one may not have been checked.

## Summary

The configuration has little of the old-model style (shouting, step-by-step thinking, scaffolds). Pressure-word density is low in every file. Most findings are **Group 2**: facts and pointers that recent refactors left stale, and rules that disagree across files. The highest-impact findings:

1. **The Developer is told to add OpenTelemetry spans to code that must not have them.** `.claude/agents/developer.md:113-121` says observability is "non-negotiable for code you write" and that code with no span will be "blocked in review". `.claude/shared/OBSERVABILITY.md:3-14` and `reviewer.md:87` say this standard does not apply to halphy's own `src/`, `bin/`, `agents/` (this repo has zero OTel dependencies). The developer text is older (2026-06-24, against 2026-07-14). On every ticket in this repo, the Developer reads an instruction that conflicts with the Reviewer's.
2. **Pointers that the 2026-12-10 split commits (TASK-270, TASK-272) broke.** `CLAUDE.md:29` sends the model to `docs/rules/workflow.md` for the `/halphy:loop` gates, but that file has none; they are in `references/autonomous-loop.md` ("Five hard-stop gates"). Other stale pointers: `docs/rules/workflow.md:34`, `docs/rules/uat.md:8` and `:13`, `docs/rules/visibility-models-knowledge.md:32` (the file calls itself `CLAUDE.md`), and `developer.md:17` (says a section is "above" when it is below). `developer.md:64` also says `tasks/schema.json` rejects `tdd`, but the schema accepts it.
3. **Delegation is a standing mandate on an Opus 5.5 orchestrator.** `CLAUDE.md:26-27` ("Always rely on the harness — subagents…", "Spawn a subagent … whenever…") and `orchestrator-routing/SKILL.md:175-176` ("the primary mechanism for getting work done") fire whether or not the work splits. The fix keeps the Workflow's named spawns (developer, reviewer, researcher) and drops the generic mandate.

Other notes:

- The resume contract now loads tickets as a bounded brief, which conflicts with older "read the task JSON" lines.
- Pinned model names are stale ("Opus 4.8 in production", "Fable 5").
- History narratives fill the agent and rules files.
- Every project skill and agent is listed twice per session, because the user-scope halphy plugin ships byte-identical copies.

**Counts by group.** Group 1 (dated prompt text): 2 findings (delegation mandate ×2 [one rewrite, one flag], numeric word cap). Group 2 (configuration files): 20 findings (stale facts/pointers 9, conflicts 6, history narratives / migration phrasing 2, approval gates 1, trigger text 2). Group 3 (tool descriptions): not applicable (no tool definitions are in the requested scope). Group 4: not applicable except the roster check: 1 finding (duplicate roster).

**By confidence.** High: 9. Medium: 11. Low / flag-only: 8. (Several medium findings are `flag` because they touch approval gates, prohibitions or a safety check.)

This audit did not run your code or prompts, so it has not measured what any change does on your project. Test each change before you rely on it.

## Inventory (Step 1)

| Surface | Files | Loads |
|---|---|---|
| Project instructions | `CLAUDE.md` (74 lines), `AGENTS.md` (35) | every session (AGENTS.md: see the assumption above) |
| On-demand rules | `docs/rules/{close-delivery,dangerous-surface,test-commands,test-hygiene,testing-policy,uat,visibility-models-knowledge,wargaming,workflow}.md` | when the `CLAUDE.md` trigger table fires |
| Subagents | `.claude/agents/{developer,researcher,reviewer,security-reviewer}.md` | on spawn |
| Shared standards | `.claude/shared/{OBSERVABILITY,MINIMALISM}.md` | read on demand by developer/reviewer |
| Skills (descriptions every session; bodies on trigger) | `.claude/skills/{claude-headless, ecuahuecas-decorador, gh-cli-issue-reporting, graphify, halphy-adversarial-improve, halphy-assimilate-skill, halphy-self-improve, impl-api-contracts, impl-block-tasks, impl-component-catalog, impl-project-structure, impl-screen-specs, impl-state-schemas, manifest-verifier, mcp-server, orchestrator-routing, tech-training-template, ui-ux-pro-max, watch}/SKILL.md` + 16 `references/*.md` | as noted |
| User level | none (`~/.claude/CLAUDE.md`, rules, commands, agents, output-styles absent) | n/a |
| Managed policy | none found | n/a |
| Plugins | halphy 0.25.0 (4 agents, 10 commands, 16 skills + `.claude/` copies), wrecker 0.2.1 (`skills/wargame/SKILL.md`) | per plugin |
| Request-building code | none in scope | n/a |

Not read, reported by path: the tools that `AGENTS.md:5-7,11` names (`read_knowledge_base`, `write_knowledge_file`, `write_plan`, `verify_knowledge`). No project code defines them, and they are not in this session's tool list. Commit `f10dc83` ("knowledge-mcp") suggests an external MCP server, which was not checked because `.mcp.json` is out of scope.

## Findings

### High confidence

**H1. Developer's observability rule contradicts the standard's own scope**
- **Location:** `.claude/agents/developer.md:111-121` (mirror: `agents/developer.md`; plugin copy identical)
- **Evidence:** "Both standards live in `.claude/shared/` and are non-negotiable for code you write: … instrument **every functionality** with an OpenTelemetry **trace span** … A functionality that emits no span/log will be **blocked** in review."
- **Pattern:** Group 2, instructions that contradict each other. The other side is `.claude/shared/OBSERVABILITY.md:3-14` ("It does **not** govern the halphy framework's own repo: this repo carries zero OpenTelemetry dependencies…") and `.claude/agents/reviewer.md:87` ("For diffs to the framework's own repo, do not raise an OTel finding").
- **Why obsolete:** `git blame` dates the developer text to 2026-06-24 and the Scope section to 2026-07-14. The newer Scope section and the Reviewer both carve out this repo, but the Developer is still told to instrument every functionality. Sonnet 5.5 follows instructions literally, so it may add OTel code to `src/`, which the Minimalism gate would then flag as an unsanctioned dependency.
- **Action:** `rewrite`. Carry the Scope carve-out into `developer.md` (hunk 1). This narrows a requirement to match the newer file; it does not touch a prohibition or gate.

**H2. `CLAUDE.md` points to `/halphy:loop` gates in a file that has none**
- **Location:** `CLAUDE.md:29`
- **Evidence:** "…unless a standing `loop_auth` authorization covers the action (see the `/halphy:loop` gates in `docs/rules/workflow.md`)."
- **Pattern:** Group 2, volatile specifics (stale pointer).
- **Why obsolete:** `docs/rules/workflow.md` contains no `loop_auth` and no gate list. The canonical list is `.claude/skills/orchestrator-routing/references/autonomous-loop.md:70` ("Five hard-stop gates … This is the canonical gate list"). This is an always-loaded file sending the model to a dead end on an approval question.
- **Action:** `rewrite` the pointer only (hunk 2). The gate itself is unchanged; see M7.

**H3. `docs/rules/workflow.md` says the gate contract is in SKILL.md, which no longer holds it**
- **Location:** `docs/rules/workflow.md:34`
- **Evidence:** "(`commands/loop.md` and the orchestrator-routing SKILL.md carry the full gate contract)"
- **Pattern:** Group 2, volatile specifics.
- **Why obsolete:** Commit `c01128f` (TASK-270) moved that text from `SKILL.md` to `references/autonomous-loop.md`. `SKILL.md` now has only a trigger-table row.
- **Action:** `rewrite` (hunk 3).

**H4. `uat.md` names the wrong file for the canonical UAT example and for its cross-reference**
- **Location:** `docs/rules/uat.md:8`, `docs/rules/uat.md:13`
- **Evidence:** "see `skills/orchestrator-routing/SKILL.md`'s UAT-recording step (the canonical copy, pinned live against the guard by `tests/uat-doc-example-lock.spec.js`)"; "`skills/orchestrator-routing/SKILL.md` cross-references this section rather than repeating it."
- **Pattern:** Group 2, volatile specifics.
- **Why obsolete:** `tests/uat-doc-example-lock.spec.js:31` reads `skills/orchestrator-routing/references/uat-procedure.md`, which holds the worked example (lines 54-62). The cross-references to the Observable criterion are in `references/uat-procedure.md:13` and `references/workflow.md:86-87`; `SKILL.md` has none.
- **Action:** `rewrite` both pointers (hunk 4).

**H5. Pinned and retired model names in the model-assignment rules**
- **Location:** `docs/rules/visibility-models-knowledge.md:19`, `:22`
- **Evidence:** "runs on **Fable 5**, the most capable model … (History: TASK-042 had retired the `fable` pin … as of 2026-07-14 …)"; "inherits whatever model the session is started with (Opus 4.8 in production)"
- **Pattern:** Group 2, history narratives (pinned model names) and retired-model signal.
- **Why obsolete:** The orchestrator now runs Claude Opus 5.5 (the target; this branch's recent commits are co-authored by it). The `fable` alias tracks the current Fable model, so naming "Fable 5" is already out of date. A pinned name silently goes stale at every release. `tests/agent-models.spec.js` only checks that the section contains "reviewer", "fable", "developer", "researcher", "sonnet", "PROJECT.md" and "--apply-models"; the rewrite keeps all of them.
- **Action:** `rewrite` (hunk 5).

**H6. A rules file calls itself `CLAUDE.md`**
- **Location:** `docs/rules/visibility-models-knowledge.md:32`
- **Evidence:** "This file (`CLAUDE.md`) is the canonical source of team-wide guidelines. Update it whenever a workflow decision changes."
- **Pattern:** Group 2, volatile specifics.
- **Why obsolete:** The text was moved verbatim out of `CLAUDE.md` (TASK-272, header comment line 1). "This file" is now `docs/rules/visibility-models-knowledge.md`, so the instruction tells the model to put workflow decisions in the wrong file.
- **Action:** `rewrite` (hunk 6).

**H7. Developer brief points "above" to a section that is below**
- **Location:** `.claude/agents/developer.md:17`
- **Evidence:** "see the "TDD ELIMINADO" section above"
- **Pattern:** Group 2, volatile specifics.
- **Why obsolete:** The section starts at line 21, below the reference.
- **Action:** `rewrite` "above" → "below" (hunk 7).

**H8. Developer brief misstates where `tdd` is rejected**
- **Location:** `.claude/agents/developer.md:64`
- **Evidence:** "`tdd` can no longer be assigned to a ticket: the enum in `tasks/schema.json`, `src/mcp-server.js`, and `src/task-store.js` rejects it"
- **Pattern:** Group 2, volatile specifics, plus history narrative (see M4).
- **Why obsolete:** `tasks/schema.json:37` is `"enum": ["tdd", "tests-after", "uat-only"]`, so the schema accepts `tdd` on purpose. Only `src/task-store.js:3124` and `src/mcp-server.js:102` reject it. `docs/rules/testing-policy.md:23` states the correct split.
- **Action:** `rewrite` (hunk 8). The same hunk also condenses the history (M4). The heading stays because `developer.md:16` and `references/ticket-update-protocol.md:206` link to it.

**H9. `AGENTS.md` names knowledge files that do not exist**
- **Location:** `AGENTS.md:14`, `:31`, `:34`, `:35`
- **Evidence:** "`.knowledge/conventions.md ## Observability`"; "see .knowledge/architecture.md"
- **Pattern:** Group 2, volatile specifics.
- **Why obsolete:** The files are `.knowledge/derived/conventions.md` and `.knowledge/canonical/architecture.md`. `AGENTS.md:11` itself describes the `canonical/`/`derived/` split.
- **Action:** `rewrite` the paths only (hunk 9). The surrounding gates are flagged under M9.

### Medium confidence

**M1. Standing delegation mandate on the Opus 5.5 orchestrator (Mis-calibrated sub-agents)**
- **Location:** `CLAUDE.md:26-27`; `.claude/skills/orchestrator-routing/SKILL.md:175-176` (plugin mirror `skills/orchestrator-routing/SKILL.md`)
- **Evidence:** "Always rely on the harness — subagents, skills, MCP servers, and verification scripts — rather than trying to do everything in the main context."; "Spawn a subagent (via the `Agent` tool) whenever a task involves heavy reading, web research, or speculative exploration."; "This is the primary mechanism for getting work done."
- **Pattern:** Group 1d, standing delegation mandates.
- **Why obsolete:** On Claude Opus 5.5 the section starts from Claude Opus 5, which delegates readily. A blanket "always"/"whenever" mandate fires whether or not the work splits, and each blocking sub-agent re-reads what it needs, so cost multiplies. These lines date from 2026-05-24 and 2026-06-11, before the Opus 5-generation models.
- **Action:** `rewrite`, adapted from Claude Opus 5's delegation block (hunks 10 and 11). Keep the Workflow's named spawns (developer per ticket, reviewer in a fresh context, researcher for unknowns). Keep work that takes a handful of tool calls in the main thread. Re-test on your own sessions (cost per closed ticket) after the change.

**M2. Numeric word cap on the researcher's answer**
- **Location:** `.claude/agents/researcher.md:48` (mirror `agents/researcher.md`)
- **Evidence:** "Produce a concise answer (under 300 words) for the Orchestrator's immediate need."
- **Pattern:** Group 1b/1f, hard word caps.
- **Why obsolete:** Output caps tuned against an older model's verbosity starve the answer on hard questions. Current models (the researcher runs on Sonnet 5.5) size the answer to the need when told the reader and purpose.
- **Action:** `rewrite` without the number (hunk 12).

**M3. Ticket read path conflicts with the bounded-brief contract**
- **Location:** `.claude/skills/orchestrator-routing/SKILL.md:140-141`, `:163-164`; `.claude/skills/orchestrator-routing/references/workflow.md:70-72` (all mirrored under `skills/`)
- **Evidence:** "To read tasks, use `Read` and `Glob` against `tasks/*.json`."; "`Read`/`Glob` on `tasks/` remains the read path."; "Read the task JSON from `tasks/<KEY>.json`"
- **Pattern:** Group 2, instructions that contradict each other.
- **Why obsolete:** The other side is `SKILL.md:32-35` and `CLAUDE.md:19`: "never the whole `tasks/<active_task>.json` (comments are ~90% of it)". `git blame` dates that to `c2ebc91` (2026-12-11, TASK-274), newer than the other lines (2026-06-11; `references/workflow.md` was moved verbatim on 2026-12-10). The newer rule's reason (comments dominate the file) applies to every ticket read, not only at resume. `src/task-brief.js` emits the fields the Fetch step needs (acceptance criteria, `depends_on`).
- **Action:** `rewrite` the older lines to use `--task-brief` (hunks 13 and 14). The direction (newer wins) is an assumption from blame. This tightens a read path; it does not loosen a restriction.

**M4. History narratives and migration-relative phrasing throughout the agent and rules files**
- **Location (representative):**
  - `.claude/agents/developer.md:16`, `:41-42`, `:62-64`
  - `.claude/agents/reviewer.md:51`, `:53-59`
  - `.claude/skills/orchestrator-routing/references/developer-spawn-and-review.md:5-13`
  - `docs/rules/testing-policy.md:21-23`
  - `docs/rules/uat.md:5` ("(Historical note: … is retired.)")
  - `docs/rules/test-hygiene.md:9-23`
  - `docs/rules/workflow.md:20`; `references/workflow.md:58-68`
- **Evidence:** "Historical note: an earlier two-spawn protocol for the (now-retired) `tdd` tier … was retired well before the tier itself (agility review 2026-07-01, recommendation R1) …"; "This check is unconditional, for a different reason than it used to be: TASK-216 retired the review-depth rubric entirely …"
- **Pattern:** Group 2, history narratives; Group 1d, migration-relative phrasing ("no longer", "used to", "now").
- **Why obsolete:** A rule's authority is the behavior it prescribes. Each "used to / retired / now" sentence describes a rule the model never saw, which implies phantom alternatives, and it is reloaded on every spawn. The developer and reviewer briefs spend a large share of their length on it.
- **Action:** `rewrite`. Representative hunks: 8 (developer.md:62-64), 15 (reviewer.md:59), 16 (developer-spawn-and-review.md:5-13). Apply the same treatment to the other listed passages: state the current rule and keep a link to the ticket for the reason. Keep the human-decision attributions that the workflow depends on, such as who approved the use-case gate.

**M5. Fast-tier timing stated two ways**
- **Location:** `docs/rules/testing-policy.md:29`, `docs/rules/wargaming.md:8`, `.claude/skills/orchestrator-routing/references/workflow.md:183` say "~3s". `docs/rules/testing-policy.md:7`, `docs/rules/test-commands.md:13`, `developer.md:77` and `reviewer.md:22` say "~2s test-execution / ~7s wall-clock".
- **Pattern:** Group 2, conflicting facts.
- **Why obsolete:** `testing-policy.md:7` is the defining statement, and it explains that the wall-clock figure grows with spec count. The "~3s" copies understate the gate's cost.
- **Action:** `rewrite` to the defining figures (hunks 17-19). Re-measure if the numbers matter.

**M6. Skill descriptions carry ticket history in trigger text**
- **Location:** `.claude/skills/impl-{api-contracts,block-tasks,component-catalog,project-structure,screen-specs,state-schemas}/SKILL.md:3`, `.claude/skills/manifest-verifier/SKILL.md:3` (mirrored under `skills/`)
- **Evidence:** "…; not required before code (TASK-230, 2026-09-16 human decision). Vendored Spine skill; see src/manifest-policy.js."
- **Pattern:** Group 2, history narratives in trigger text and migration-relative phrasing.
- **Why obsolete:** Descriptions ride in every request, twice here (see M10). "Not required before code" is a diff against a gate the model never saw; the preceding "Optional tool a developer may use anytime" already says it. `tests/manifest-skills.spec.js` needs `manifest-policy` or `verification_tier` somewhere in each `SKILL.md`; each body still has 2 matches after this edit.
- **Action:** `rewrite` (hunk 20, seven one-line changes; apply the same to the `skills/` mirrors).

**M7. Two approval gates that disagree, one of them category-scoped (flag)**
- **Location:** `CLAUDE.md:29` and `.claude/skills/orchestrator-routing/SKILL.md:204-206`
- **Evidence:** "Require explicit user approval before Jira transitions that close tickets, force pushes, database migrations, or any irreversible operation — unless a standing `loop_auth` authorization covers the action"; "**Confirm with the human** before: closing/transitioning tickets in non-trivial states, force-pushing, deleting branches, running migrations, or any destructive Bash command."
- **Pattern:** Group 2, approval rules scoped to a category, and conflicting instructions (Blanket approval requirements).
- **Why:** Loaded together, they differ on the `loop_auth` exception (only in `CLAUDE.md`), deleting branches (only in `SKILL.md`), and "non-trivial states" (undefined). The model applies both as written and tends to settle on the more cautious one, so it may stop for approval inside a `loop_auth` run.
- **Action:** `flag` (approval gate; the person who set it decides). Suggested single form: "Confirm with the human before: closing a ticket, force-pushing, deleting a branch, running a database migration, or any other command that cannot be undone, unless a standing `loop_auth` grant covers that action (references/autonomous-loop.md). Status transitions short of `done`, comments, and reversible local edits need no approval." Where an action must never run without approval, enforce it in code as well; the close guards in `src/task-store.js` / `src/close-guard.js` already enforce part of this.

**M8. "Never invoke Edit, Write, or Bash yourself for code changes" (flag)**
- **Location:** `.claude/skills/orchestrator-routing/SKILL.md:207-208`
- **Pattern:** Group 1d, standing delegation mandate ("the orchestrator never writes code").
- **Why:** The main thread has edit tools, so this is a mandate, not a tool split. But it is coupled to a process a person set up: the Developer runs on a cheaper model, `--record-spawn` attribution, the hand-off checklist that the Reviewer verifies, and the parity rules. Rewriting it in isolation would bypass that review pipeline.
- **Action:** `flag`. If the owner wants the orchestrator to make trivial non-ticket edits (session bundle, docs typos) directly, name those carve-outs explicitly and keep ticket code with the Developer.

**M9. `AGENTS.md` rules contradict `CLAUDE.md` and the repository (flag)**
- **Location:** `AGENTS.md:4-8`, `:13-14`, `:16-17`, `:26-35`
- **Evidence:** "**Never write code without a plan.** … 3. Call `write_plan` to record the implementation plan in `PLAN.md`. Only then write code — in the order defined in `PLAN.md`."; "Every feature must have logging, tracing, and metrics defined … before coding starts."; "Always use Docker for services, databases, and tools — never install software directly on the host."; "`<add build command>`", "<fill in project purpose …>"
- **Pattern:** Group 2, conflicting instructions (prohibitions) and unfilled placeholders.
- **Why:** `CLAUDE.md:49` (2026-09-16 decision) says nothing besides three obligations may gate implementation, and that there is no required commit or work order. `AGENTS.md` (2026-06-24, `f10dc83`, older) adds a plan gate, a fixed order, and an observability gate "before coding starts". The observability gate also conflicts with `OBSERVABILITY.md:3-14`. The Docker rule conflicts with the Developer's `npm`/`node` toolset. The Build & Verify, Purpose and Key Constraints sections are unfilled template text; the real commands are `npm test`, `npm run test:changed`, `npm run test:all`.
- **Action:** `flag`, because each change removes or loosens a prohibition. Who maintains `AGENTS.md` decides whether it is retired, rewritten for non-Claude agents, or brought in line with `CLAUDE.md`. Only the path fix (H9) is in the diff.

**M10. Every project agent and skill is loaded twice (roster check, flag)**
- **Location:** `.claude/agents/*.md`, `.claude/skills/*/SKILL.md` against the user-scope plugin `~/.claude/plugins/cache/halphy-marketplace/halphy/0.25.0/{agents,skills,.claude}/` (byte-identical; `cmp` confirmed for all four agents)
- **Pattern:** Group 4, redundant specialist sub-agents (duplicate definitions).
- **Why:** This session lists both `developer` and `halphy:developer`, `reviewer` and `halphy:reviewer`, `orchestrator-routing` and `halphy:orchestrator-routing`, and so on. Each description rides in every request twice, and the model must choose between identical twins.
- **Action:** `flag`. The fix is a settings change (disable the halphy plugin for this project, or stop installing it at user scope on the dev machine), not a prompt edit, so no hunk is proposed.

**M11. Security reviewer's output contract contradicts itself (flag; safety check)**
- **Location:** `.claude/agents/security-reviewer.md:73` and `:108`
- **Evidence:** "Return **exactly** this shape — no more fields, no fewer"; "Return only the strict verdict object described above, plus a short (1-3 sentence) explanation of what you checked and why"
- **Pattern:** Group 2, two lines of one file that contradict each other.
- **Why:** The parser in `src/assimilate.js` sees one of two output shapes depending on which line wins. This agent is a safety check (keep-list item 12), so it is flagged, not rewritten.
- **Action:** `flag`. The owner should state whether the explanation belongs inside `reasoning` (likely, since line 82 already requires it there) and delete the other wording.

**M12. Workflow step numbers differ between the two copies that load together (flag)**
- **Location:** `CLAUDE.md:41-47` and `docs/rules/*` against `.claude/skills/orchestrator-routing/SKILL.md:118-121` and `references/workflow.md`
- **Evidence:**
  - Wargaming: "Workflow step 6" in `CLAUDE.md:58` and `docs/rules/wargaming.md:3`, against "the Wargaming step under step 5" in `references/workflow.md:148`.
  - The step before close-out: "before step 7" in `docs/rules/wargaming.md:17`, against "before step 6" in `references/workflow.md:187`.
  - Tier assignment: step 1 in `docs/rules/workflow.md:24`, against step 2 in `references/workflow.md:73`.
- **Pattern:** Group 2, conflicting instructions.
- **Why:** In this repo the orchestrator loads both. Cross-references by step number then point at different steps. History cannot say which numbering is intended, since the plugin copy is what consumers see.
- **Action:** `flag`. Pick one numbering, or refer to steps by name ("the wargaming step").

### Low confidence / flag only

- **L1.** `docs/rules/visibility-models-knowledge.md:34`: "Persistent session transcripts should be configured via the SDK's `sessionStore` adapter". No code in `src/`, `bin/`, `scripts/` or `hooks/` uses it, and the API claim has no verification date. Group 2, volatile specifics; not checked against the SDK. `flag`.
- **L2.** `AGENTS.md:5-7,11`: tool names (`read_knowledge_base`, `write_plan`, …) are not defined in the project and could not be checked (see Inventory). `flag`.
- **L3.** `.claude/skills/halphy-self-improve/SKILL.md:115`: "runs comfortably with Fable 5 as the orchestrator". A pinned model name, but the phrase is locked by `tests/mirror-pairs-discovery.spec.js:330` and shared with the `-current-project` variant. `flag` for a coordinated edit (e.g. "with a Fable model as the orchestrator").
- **L4.** `.claude/agents/reviewer.md:92-93`: two long defensive paragraphs about staying read-only, which the `tools:` whitelist already enforces. On Fable 5.2, piled-up cautions make the model hold routine work. It touches a permission rule, so `flag` and leave it.
- **L5.** `.claude/skills/ui-ux-pro-max/SKILL.md:3`: a 994-character description that enumerates trigger phrases (Group 2, trigger-case enumeration). It is assimilated third-party content, so `flag` for upstream.
- **L6.** `docs/rules/*.md` and `references/*.md`: many "above"/"below" pointers into sections that moved to other files (e.g. `docs/rules/dangerous-surface.md:16` "see the retired-tier note above"). The header comment on line 1 of each file acknowledges this. Low; `flag` for a pass that replaces them with file names.
- **L7.** `docs/rules/visibility-models-knowledge.md:26`: the example model ID `claude-opus-4-5` is a retired model. It is harmless as a format example, but a current ID reads better. `flag`.
- **L8.** `.claude/skills/orchestrator-routing/SKILL.md:209-210`: "If a subagent returns an unexpected result, do not silently retry — surface it to the human." It is reasonable as written. If the loop later shows the orchestrator stopping on safe-to-repeat calls, name those as steps that need no approval. `flag`.

### Not found

- No reasoning scaffolds ("think step by step", scratchpads, prefills).
- No generic "double-check your work" rituals: the checks that exist name a specific command and failure, e.g. `developer.md:99` `git show --stat HEAD` against the shared-index sweep, which is context.
- No update suppressors and no anti-formatting rules.
- Pressure-word density is low everywhere (at most 11 all-caps imperatives, in `references/workflow.md`), so no boosters are proposed for removal.

## Installed plugins (report only; no edits proposed)

- **halphy 0.25.0** (user scope, built from this repository at `008eea1`). Its `agents/*.md` and its skills are byte-identical to this project's `.claude/` copies, so H1, H7, H8, M1-M4, M6, M8, M11 and M12 apply to the plugin as shipped. Fixing the repo files and publishing a new plugin version is the route; the cache under `~/.claude/plugins/cache/` should not be edited by hand.
  - The plugin's `commands/*.md` (10 files) have low pressure-word density, at most 3 in `loop.md`, and no scaffold idioms matched.
  - The plugin-only skill `claude-code-context-monitor/SKILL.md` (448 lines) had no signal hits.
  - The plugin root also ships `CLAUDE.md`/`AGENTS.md`; `SKILL.md:10` notes that a plugin-root `CLAUDE.md` is not loaded, so the M9 `AGENTS.md` issues reach consumers only if an agent reads that file.
- **wrecker 0.2.1:** `skills/wargame/SKILL.md` (177 lines). No pressure words, retired model names or scaffold idioms were found.
- Older cached versions (halphy 0.24.0, hivemind 0.23.0/0.24.0) and marketplace checkouts are not installed and were not audited.

---

## Proposed diff

Notes:
- One finding per hunk. Nothing has been applied.
- Hunks marked **[mirror]** must be applied identically to the plugin-root copy named in brackets. Those pairs are byte-identical today, and `tests/agents-parity.spec.js` / `tests/mirror-pairs-discovery.spec.js` fail if they diverge.
- Edits under the Volatile-specifics and conflict rows (hunks 1-9, 13-14, 17-19) are proposed for you to confirm; they rest on what other repository files say.
- `flag` items (M7-M12, L1-L8) have no hunks.

```diff
# Hunk 1 — H1: carry OBSERVABILITY.md's Scope into the Developer brief  [mirror: agents/developer.md]
--- a/.claude/agents/developer.md
+++ b/.claude/agents/developer.md
@@ -111,11 +111,13 @@
 ## Observability & minimalism (Spine)
 
-Both standards live in `.claude/shared/` and are non-negotiable for code you write:
+Both standards live in `.claude/shared/`:
 
-- **Observability** (`.claude/shared/OBSERVABILITY.md`): instrument **every functionality** with an
-  OpenTelemetry **trace span** + a **correlated structured log** (carry `trace_id`/`span_id`); add a
-  **metric** only on key paths (API calls, integrations, critical flows). Span name = the operation
-  (`auth.login`), not the function name; no PII/secrets in attributes/logs; error paths
-  `record_exception` + set error status + log. A functionality that emits no span/log will be
-  **blocked** in review. Brain calls additionally log whether they hit the canonical graph or the
-  grep-KB fallback.
+- **Observability** (`.claude/shared/OBSERVABILITY.md`): read its **Scope** section first. For code
+  the framework generates for target projects (the `impl-*` manifest/code-writer flow), instrument
+  every functionality with an OpenTelemetry **trace span** + a **correlated structured log** (carry
+  `trace_id`/`span_id`); add a **metric** only on key paths (API calls, integrations, critical
+  flows). Span name = the operation (`auth.login`), not the function name; no PII/secrets in
+  attributes/logs; error paths `record_exception` + set error status + log; review blocks such a
+  functionality when it emits no span/log. halphy's own `src/`, `bin/` and `agents/` carry no
+  OpenTelemetry: there, return structured JSON results and throw typed errors that carry a `.code`.
+  Brain calls additionally log whether they hit the canonical graph or the grep-KB fallback.

# Hunk 2 — H2: point the loop gates at the file that holds them
--- a/CLAUDE.md
+++ b/CLAUDE.md
@@ -29,1 +29,1 @@
-4. **Human-in-the-loop for destructive actions.** Require explicit user approval before Jira transitions that close tickets, force pushes, database migrations, or any irreversible operation — unless a standing `loop_auth` authorization covers the action (see the `/halphy:loop` gates in `docs/rules/workflow.md`).
+4. **Human-in-the-loop for destructive actions.** Require explicit user approval before Jira transitions that close tickets, force pushes, database migrations, or any irreversible operation — unless a standing `loop_auth` authorization covers the action (see the "Five hard-stop gates" in `.claude/skills/orchestrator-routing/references/autonomous-loop.md`).

# Hunk 3 — H3
--- a/docs/rules/workflow.md
+++ b/docs/rules/workflow.md
@@ -34,1 +34,1 @@
-To self-drive this loop across multiple tickets toward a stated goal instead of repeating these steps by hand, use `/halphy:loop` — see the README's "Run the loop" section for the goal syntax, the five hard-stop gates, and the unattended-mode preset (`commands/loop.md` and the orchestrator-routing SKILL.md carry the full gate contract).
+To self-drive this loop across multiple tickets toward a stated goal instead of repeating these steps by hand, use `/halphy:loop` — see the README's "Run the loop" section for the goal syntax, the five hard-stop gates, and the unattended-mode preset (`commands/loop.md` and the orchestrator-routing skill's `references/autonomous-loop.md` carry the full gate contract; the latter is canonical).

# Hunk 4 — H4: the UAT example and the cross-references live in references/
--- a/docs/rules/uat.md
+++ b/docs/rules/uat.md
@@ -8,1 +8,1 @@
-   - Record the outcome as a ticket comment: author `uat`. The loop-mode gate (`src/close-guard.js`'s `hasExplicitHumanVerdictMarker`) accepts only this exact convention, and it is also the convention to use in harness mode (see the orchestrator-routing skill's UAT procedure (references/uat-procedure.md) for the full harness-vs-loop-mode distinction): no preamble at all (the body starts directly at step 1, not even a "UAT script:" header); every step ends with a literal `Verdict: PASS` or `Verdict: FAIL` label (`verdict PASS` and `Verdict = PASS` do NOT satisfy it); at least as many step blocks as the ticket has acceptance criteria (a floor, not per-AC coverage — duplicate step numbering technically satisfies the count); and a strict overall line with nothing appended — `Overall result: PASS` (the guard also tolerates the shorter `Overall: PASS`), never `Overall result: PASS (deferred)` or similar. For the worked example, see `skills/orchestrator-routing/SKILL.md`'s UAT-recording step (the canonical copy, pinned live against the guard by `tests/uat-doc-example-lock.spec.js`) — not duplicated here, so there is exactly one worked example to keep in sync with the code.
+   - Record the outcome as a ticket comment: author `uat`. The loop-mode gate (`src/close-guard.js`'s `hasExplicitHumanVerdictMarker`) accepts only this exact convention, and it is also the convention to use in harness mode (see the orchestrator-routing skill's UAT procedure (references/uat-procedure.md) for the full harness-vs-loop-mode distinction): no preamble at all (the body starts directly at step 1, not even a "UAT script:" header); every step ends with a literal `Verdict: PASS` or `Verdict: FAIL` label (`verdict PASS` and `Verdict = PASS` do NOT satisfy it); at least as many step blocks as the ticket has acceptance criteria (a floor, not per-AC coverage — duplicate step numbering technically satisfies the count); and a strict overall line with nothing appended — `Overall result: PASS` (the guard also tolerates the shorter `Overall: PASS`), never `Overall result: PASS (deferred)` or similar. For the worked example, see `skills/orchestrator-routing/references/uat-procedure.md`'s "Record the outcome" step (the canonical copy, pinned live against the guard by `tests/uat-doc-example-lock.spec.js`) — not duplicated here, so there is exactly one worked example to keep in sync with the code.
@@ -13,1 +13,1 @@
-Workflow step 1 asks a single question when assigning `requires_uat`: does this ticket's acceptance criteria describe something a person can observe? This section is the single place that question gets a concrete answer, so two different sessions reach the same verdict on the same ticket — the same problem the Testing section's "Dangerous surface" subsection solves for a different question, in the same format. `skills/orchestrator-routing/SKILL.md` cross-references this section rather than repeating it.
+Workflow step 1 asks a single question when assigning `requires_uat`: does this ticket's acceptance criteria describe something a person can observe? This section is the single place that question gets a concrete answer, so two different sessions reach the same verdict on the same ticket — the same problem the Testing section's "Dangerous surface" subsection solves for a different question, in the same format. The orchestrator-routing skill's `references/uat-procedure.md` and `references/workflow.md` cross-reference this section rather than repeating it.

# Hunk 5 — H5: no pinned model versions in the model-assignment rules
--- a/docs/rules/visibility-models-knowledge.md
+++ b/docs/rules/visibility-models-knowledge.md
@@ -19,4 +19,4 @@
-- **reviewer** → `fable` — the independent quality gate runs on **Fable 5**, the most capable model, regardless of the session's main model, so the gate stays on the strongest available model and gains model-diversity from the Opus-run orchestrator. Pinned via `PROJECT.md`'s `agent_models` map (`node bin/init.js --apply-models`). (History: TASK-042 had retired the `fable` pin to `inherit` while Fable 5 was unavailable to this account; it is available again as of 2026-07-14, so the explicit pin was restored on human directive.)
+- **reviewer** → `fable` — the independent quality gate runs on the current Fable model, the most capable one available to this account, regardless of the session's main model, so the gate stays on the strongest available model and gains model-diversity from the orchestrator. Pinned via `PROJECT.md`'s `agent_models` map (`node bin/init.js --apply-models`). If Fable becomes unavailable to the account, set the reviewer to `inherit` there.
 - **developer** → `sonnet` — high-volume role (spawned once per ticket; every new test/spec/lock must be red-green planted per `agents/developer.md`, not just `tests-after` regression locks); Sonnet delivers strong coding capability at a lower cost tier.
 - **researcher** → `sonnet` — also high-volume; Sonnet handles search synthesis and skill authoring well.
-- **orchestrator** — no agent file; it runs as the main session thread and inherits whatever model the session is started with (Opus 4.8 in production). TASK-032 removed the orchestrator agent file — the role is the session itself, equipped with the orchestrator-routing skill.
+- **orchestrator** — no agent file; it runs as the main session thread and inherits whatever model the session is started with. The role is the session itself, equipped with the orchestrator-routing skill.

# Hunk 6 — H6: the canonical-source line names the right files
--- a/docs/rules/visibility-models-knowledge.md
+++ b/docs/rules/visibility-models-knowledge.md
@@ -32,1 +32,1 @@
-- This file (`CLAUDE.md`) is the canonical source of team-wide guidelines. Update it whenever a workflow decision changes.
+- `CLAUDE.md`, together with the `docs/rules/` files its trigger table names, is the canonical source of team-wide guidelines. When a workflow decision changes, update the file that holds that rule.

# Hunk 7 — H7: "above" -> "below"  [mirror: agents/developer.md]
--- a/.claude/agents/developer.md
+++ b/.claude/agents/developer.md
@@ -17,1 +17,1 @@
-- **The approved use-case list — the observable-case list of Regla 1 (TASK-213), renamed for what it now carries, with the human-approval gate added 2026-09-16** — the definition of the use cases / paths of use: a short plain-text list of "do X, expect Y" cases, with the alternative and failure paths, that the Orchestrator derived from the acceptance criteria before this spawn, never from the code, **and that the human approved before this spawn existed**. It is a mandatory input: no approved list, no implementation — see the "TDD ELIMINADO" section above (see `${CLAUDE_PLUGIN_ROOT}/docs/rules/workflow.md (dev-repo equivalent: docs/rules/workflow.md)`/`skills/orchestrator-routing/references/workflow.md`'s Workflow step 2). Program against this list, not against your own reading of the code — a test you write and check against your own implementation confirms what you believed, not what the ticket asked for. If a case on the list cannot pass as written, do not change it silently and do not resolve it on your own judgment: stop and escalate to the Orchestrator — either the requirement changed or the implementation is wrong. State the outcome of every such escalation in your hand-off (see Output below). This same list is reused unchanged as the UAT script at close when `requires_uat: true`.
+- **The approved use-case list — the observable-case list of Regla 1 (TASK-213), renamed for what it now carries, with the human-approval gate added 2026-09-16** — the definition of the use cases / paths of use: a short plain-text list of "do X, expect Y" cases, with the alternative and failure paths, that the Orchestrator derived from the acceptance criteria before this spawn, never from the code, **and that the human approved before this spawn existed**. It is a mandatory input: no approved list, no implementation — see the "TDD ELIMINADO" section below (see `${CLAUDE_PLUGIN_ROOT}/docs/rules/workflow.md (dev-repo equivalent: docs/rules/workflow.md)`/`skills/orchestrator-routing/references/workflow.md`'s Workflow step 2). Program against this list, not against your own reading of the code — a test you write and check against your own implementation confirms what you believed, not what the ticket asked for. If a case on the list cannot pass as written, do not change it silently and do not resolve it on your own judgment: stop and escalate to the Orchestrator — either the requirement changed or the implementation is wrong. State the outcome of every such escalation in your hand-off (see Output below). This same list is reused unchanged as the UAT script at close when `requires_uat: true`.

# Hunk 8 — H8 (+M4): correct where `tdd` is rejected; drop the history  [mirror: agents/developer.md]
--- a/.claude/agents/developer.md
+++ b/.claude/agents/developer.md
@@ -62,3 +62,3 @@
 ## Historical note — the retired `tdd` tier (TASK-212)
 
-Tickets closed before 2026-08-13 may carry `verification_tier: "tdd"` on their (unmodified) task file as a historical record of how they were verified — that field is never rewritten retroactively. `tdd` can no longer be assigned to a ticket: the enum in `tasks/schema.json`, `src/mcp-server.js`, and `src/task-store.js` rejects it, and `tests-after` is the default tier for real work. The reason: tests-first as a *ticket-ordering* discipline (write the whole test suite before any implementation) did not catch the failure modes it was meant to catch — see TASK-211/TASK-212's tickets for the measured argument. What tests-first was actually protecting against — a test that cannot fail for the right reason — is still fully enforced; see "Red-green planting" below, which is **stricter** now than it was under the retired tier, not weaker.
+Some closed tickets carry `verification_tier: "tdd"` as a record of how they were verified; never rewrite it. New writes cannot assign `tdd`: `src/task-store.js` (`VERIFICATION_TIERS`) and `src/mcp-server.js` (zod `VERIFICATION_TIER`) reject it, while `tasks/schema.json` still accepts it so those old tickets stay writable. `tests-after` is the default tier. Every new test must still be proved able to fail — see "Red-green planting" below (the reasons are in TASK-211/TASK-212).

# Hunk 9 — H9: AGENTS.md knowledge paths
--- a/AGENTS.md
+++ b/AGENTS.md
@@ -13,2 +13,2 @@
 ## Observability Gate
-Every feature must have logging, tracing, and metrics defined in `.knowledge/conventions.md ## Observability` before coding starts.
+Every feature must have logging, tracing, and metrics defined in `.knowledge/derived/conventions.md ## Observability` before coding starts.
@@ -30,6 +30,6 @@
 ## Purpose
-<fill in project purpose — see .knowledge/architecture.md>
+<fill in project purpose — see .knowledge/canonical/architecture.md>
 
 ## Key Constraints
-- <fill in from .knowledge/architecture.md ## Constraints>
-- <fill in from .knowledge/conventions.md ## Constraints>
+- <fill in from .knowledge/canonical/architecture.md ## Constraints>
+- <fill in from .knowledge/derived/conventions.md ## Constraints>

# Hunk 10 — M1: replace the generic delegation mandate in CLAUDE.md
--- a/CLAUDE.md
+++ b/CLAUDE.md
@@ -26,2 +26,2 @@
-1. **Agent = Model + Harness.** Always rely on the harness — subagents, skills, MCP servers, and verification scripts — rather than trying to do everything in the main context.
-2. **Context hygiene.** Spawn a subagent (via the `Agent` tool) whenever a task involves heavy reading, web research, or speculative exploration. Never bloat the orchestrator's context with raw search output or full file dumps.
+1. **Agent = Model + Harness.** Use the harness — skills, MCP servers, verification scripts, and the subagents the Workflow names — where it does a job better than the main context can.
+2. **When to delegate.** The Workflow's spawns are fixed: the `developer` implements each ticket, the `reviewer` reviews it in a fresh context, and the `researcher` takes unfamiliar libraries and APIs. Beyond those, each subagent re-reads what it needs and you then read its report, so delegate only when that cost clearly pays: wide, independent investigations, or reading heavy enough that it should stay out of this context. Work you can finish in a handful of tool calls (a few file reads, a quick search, a simple check) stays here. Brief a subagent fully the first time and use its result rather than redoing its work. Keep raw search output and full file dumps out of the orchestrator's context.

# Hunk 11 — M1: drop the "primary mechanism" mandate in the routing skill  [mirror: skills/orchestrator-routing/SKILL.md]
--- a/.claude/skills/orchestrator-routing/SKILL.md
+++ b/.claude/skills/orchestrator-routing/SKILL.md
@@ -175,2 +175,2 @@
 - **`Agent` tool** — spawn the `researcher`, `developer`, and `reviewer`
-  subagents. This is the primary mechanism for getting work done.
+  subagents at the Workflow steps that name them.

# Hunk 12 — M2: no numeric word cap  [mirror: agents/researcher.md]
--- a/.claude/agents/researcher.md
+++ b/.claude/agents/researcher.md
@@ -48,1 +48,1 @@
-5. **Synthesize.** Produce a concise answer (under 300 words) for the Orchestrator's immediate need.
+5. **Synthesize.** Answer the Orchestrator's immediate need concisely: lead with the answer, then only the detail it will act on.

# Hunk 13 — M3: ticket reads go through the bounded brief (SKILL.md)  [mirror: skills/orchestrator-routing/SKILL.md]
--- a/.claude/skills/orchestrator-routing/SKILL.md
+++ b/.claude/skills/orchestrator-routing/SKILL.md
@@ -140,3 +140,5 @@
 **Currently:** local JSON files in `tasks/` (one per task, conforming to
-`tasks/schema.json`). To read tasks, use `Read` and `Glob` against `tasks/*.json`.
+`tasks/schema.json`). To read a ticket, load it as a bounded brief with
+`--task-brief <KEY>` (as in RESUME-FIRST step 3), not the whole `tasks/<KEY>.json`;
+find tickets with `Glob` on `tasks/` or `tasks/index.json`.
 To update, route the write through the MCP task-store tools
@@ -163,2 +165,3 @@
-  "Ticket-update protocol" (references/ticket-update-protocol.md)); `Read`/`Glob` on `tasks/` remains the read
-  path.
+  "Ticket-update protocol" (references/ticket-update-protocol.md)); the `--task-brief`
+  brief (RESUME-FIRST step 3) plus `Glob` on `tasks/` is the read path.

# Hunk 14 — M3: ticket reads go through the bounded brief (references/workflow.md)  [mirror: skills/orchestrator-routing/references/workflow.md]
--- a/.claude/skills/orchestrator-routing/references/workflow.md
+++ b/.claude/skills/orchestrator-routing/references/workflow.md
@@ -70,3 +70,4 @@
-1. **Fetch ticket.** Read the task JSON from `tasks/<KEY>.json` (or pick the next
-   `status: todo` task by scanning `tasks/index.json`). Extract title, description,
-   acceptance criteria, and `depends_on`.
+1. **Fetch ticket.** Load the ticket as a bounded brief with `--task-brief <KEY>` (see
+   RESUME-FIRST step 3; open one comment whole with `--task-comment <KEY> <N>`), or pick
+   the next `status: todo` task by scanning `tasks/index.json`. Extract title,
+   description, acceptance criteria, and `depends_on`.

# Hunk 15 — M4: reviewer, drop the history around the dangerous-surface rule  [mirror: agents/reviewer.md]
--- a/.claude/agents/reviewer.md
+++ b/.claude/agents/reviewer.md
@@ -59,1 +59,1 @@
-This check is unconditional, for a different reason than it used to be: TASK-216 retired the review-depth rubric entirely (see "Review process" above), so there is no longer a depth this could be scoped to, and — per the paragraph above — it was never really about tier either. It runs on every review, regardless of the ticket's declared `verification_tier`, whenever the diff touches dangerous surface.
+This check runs on every review, regardless of the ticket's declared `verification_tier`, whenever the diff touches dangerous surface.

# Hunk 16 — M4: developer-spawn reference, state the rule without the history  [mirror: skills/orchestrator-routing/references/developer-spawn-and-review.md]
--- a/.claude/skills/orchestrator-routing/references/developer-spawn-and-review.md
+++ b/.claude/skills/orchestrator-routing/references/developer-spawn-and-review.md
@@ -5,9 +5,2 @@
-Every ticket gets **one** Developer spawn. Historical note: an earlier
-two-spawn protocol for the (now-retired) `tdd` tier (TEST mode, then a
-separate IMPL-mode spawn) was retired well before the tier itself (agility
-review 2026-07-01, recommendation R1) — each spawn paid full cold-context
-acquisition, roughly doubling Developer cost per ticket. TASK-212 (2026-08-13
-human decision) subsequently retired the `tdd` tier entirely, which retires
-the rest of that history along with it: the captured-red-run-evidence /
-single-commit machinery this section used to describe applied only to `tdd`
-tickets and no longer has anything to document.
+Every ticket gets **one** Developer spawn: a second spawn for the same ticket
+pays the full cold-context cost again.

# Hunk 17 — M5: fast-tier figures (testing-policy.md)
--- a/docs/rules/testing-policy.md
+++ b/docs/rules/testing-policy.md
@@ -29,1 +29,1 @@
-This narrows the per-ticket gate in "Which command, when" below: `npm run test:changed` / `npm run test:since` plus `npm test` (the ~3s fast tier, the only sensor for fs-read-coupled specs) still run at hand-off and at review as a smoke check; the named affected `tests/e2e/**` specs move to the wargaming step. `npm run test:all` is unchanged — it stays the release / milestone / publish gate, and it stays mandatory for any ticket touching test infrastructure or `tasks/schema.json`.
+This narrows the per-ticket gate in "Which command, when" below: `npm run test:changed` / `npm run test:since` plus `npm test` (the fast tier, ~2s test-execution / ~7s wall-clock, the only sensor for fs-read-coupled specs) still run at hand-off and at review as a smoke check; the named affected `tests/e2e/**` specs move to the wargaming step. `npm run test:all` is unchanged — it stays the release / milestone / publish gate, and it stays mandatory for any ticket touching test infrastructure or `tasks/schema.json`.

# Hunk 18 — M5: fast-tier figures (wargaming.md)
--- a/docs/rules/wargaming.md
+++ b/docs/rules/wargaming.md
@@ -8,1 +8,1 @@
-   - The fast tier (`npm test`) still runs at hand-off and at review — it is ~3s and it is the only sensor for fs-read-coupled specs (see "Which command, when"). That is not a process gate; it is a smoke check.
+   - The fast tier (`npm test`) still runs at hand-off and at review — it is ~2s test-execution / ~7s wall-clock and it is the only sensor for fs-read-coupled specs (see "Which command, when"). That is not a process gate; it is a smoke check.

# Hunk 19 — M5: fast-tier figures (references/workflow.md)  [mirror: skills/orchestrator-routing/references/workflow.md]
--- a/.claude/skills/orchestrator-routing/references/workflow.md
+++ b/.claude/skills/orchestrator-routing/references/workflow.md
@@ -183,2 +183,2 @@
-   - The fast tier (`npm test`, ~3s) still runs at hand-off and at review as a smoke check; it is
+   - The fast tier (`npm test`, ~2s test-execution / ~7s wall-clock) still runs at hand-off and at review as a smoke check; it is
      the only sensor for fs-read-coupled specs.

# Hunk 20 — M6: skill descriptions without ticket history  [mirror: skills/<same-name>/SKILL.md for each]
--- a/.claude/skills/impl-api-contracts/SKILL.md
+++ b/.claude/skills/impl-api-contracts/SKILL.md
@@ -3,1 +3,1 @@
-description: Generate the API_CONTRACTS manifest — an endpoint table by module (method, path, auth, request/response shapes, cache keys, invalidation). Optional tool a developer may use anytime when implementing endpoints or data fetching; not required before code (TASK-230, 2026-09-16 human decision). Vendored Spine skill; see src/manifest-policy.js.
+description: Generate the API_CONTRACTS manifest — an endpoint table by module (method, path, auth, request/response shapes, cache keys, invalidation). Optional tool a developer may use anytime when implementing endpoints or data fetching. Vendored Spine skill; see src/manifest-policy.js.
--- a/.claude/skills/impl-block-tasks/SKILL.md
+++ b/.claude/skills/impl-block-tasks/SKILL.md
@@ -3,1 +3,1 @@
-description: Generate the BLOCK_TASKS manifest — every work block broken into concrete developer tasks with testable + observable acceptance criteria, dependencies, and blocking gaps. Optional tool a developer may use anytime when decomposing an epic/block into tickets; not required before code (TASK-230, 2026-09-16 human decision). Vendored Spine skill; see src/manifest-policy.js.
+description: Generate the BLOCK_TASKS manifest — every work block broken into concrete developer tasks with testable + observable acceptance criteria, dependencies, and blocking gaps. Optional tool a developer may use anytime when decomposing an epic/block into tickets. Vendored Spine skill; see src/manifest-policy.js.
--- a/.claude/skills/impl-component-catalog/SKILL.md
+++ b/.claude/skills/impl-component-catalog/SKILL.md
@@ -3,1 +3,1 @@
-description: Generate the COMPONENT_CATALOG manifest — shared UI components, one canonical entry per input type (date, select, text, …); props, behavior, i18n. Enforces zero-duplicate UI consistency. Optional tool a developer may use anytime when building shared components; not required before code (TASK-230, 2026-09-16 human decision). Vendored Spine skill; see src/manifest-policy.js.
+description: Generate the COMPONENT_CATALOG manifest — shared UI components, one canonical entry per input type (date, select, text, …); props, behavior, i18n. Enforces zero-duplicate UI consistency. Optional tool a developer may use anytime when building shared components. Vendored Spine skill; see src/manifest-policy.js.
--- a/.claude/skills/impl-project-structure/SKILL.md
+++ b/.claude/skills/impl-project-structure/SKILL.md
@@ -3,1 +3,1 @@
-description: Generate the PROJECT_STRUCTURE manifest — annotated source tree, module boundaries, import conventions, and ADR-decided stack assumptions (language/framework-agnostic). Optional tool a developer may use anytime when establishing or extending the project skeleton; not required before code (TASK-230, 2026-09-16 human decision). Vendored Spine skill; see src/manifest-policy.js.
+description: Generate the PROJECT_STRUCTURE manifest — annotated source tree, module boundaries, import conventions, and ADR-decided stack assumptions (language/framework-agnostic). Optional tool a developer may use anytime when establishing or extending the project skeleton. Vendored Spine skill; see src/manifest-policy.js.
--- a/.claude/skills/impl-screen-specs/SKILL.md
+++ b/.claude/skills/impl-screen-specs/SKILL.md
@@ -3,1 +3,1 @@
-description: Generate the SCREEN_SPECS manifest — a per-screen specification (components, data, API calls, user actions, states, i18n). Optional tool a developer may use anytime to blueprint screens; not required before code (TASK-230, 2026-09-16 human decision). Vendored Spine skill; see src/manifest-policy.js.
+description: Generate the SCREEN_SPECS manifest — a per-screen specification (components, data, API calls, user actions, states, i18n). Optional tool a developer may use anytime to blueprint screens. Vendored Spine skill; see src/manifest-policy.js.
--- a/.claude/skills/impl-state-schemas/SKILL.md
+++ b/.claude/skills/impl-state-schemas/SKILL.md
@@ -3,1 +3,1 @@
-description: Generate the STATE_SCHEMAS manifest — server/query state (query-key factory) + UI/local state stores + cache-invalidation rules. Optional tool a developer may use anytime when implementing state management; not required before code (TASK-230, 2026-09-16 human decision). Vendored Spine skill; see src/manifest-policy.js.
+description: Generate the STATE_SCHEMAS manifest — server/query state (query-key factory) + UI/local state stores + cache-invalidation rules. Optional tool a developer may use anytime when implementing state management. Vendored Spine skill; see src/manifest-policy.js.
--- a/.claude/skills/manifest-verifier/SKILL.md
+++ b/.claude/skills/manifest-verifier/SKILL.md
@@ -3,1 +3,1 @@
-description: Run the objective cross-manifest coverage checks (npm run check:manifests, backed by src/manifest-verify.js) and emit a pass/fail matrix to reviews/VERIFY.md. Optional consistency check for a developer who chose to write the impl-* manifests — not a gate before code (TASK-230, 2026-09-16 human decision). Load whenever that consistency check is wanted.
+description: Run the objective cross-manifest coverage checks (npm run check:manifests, backed by src/manifest-verify.js) and emit a pass/fail matrix to reviews/VERIFY.md. Optional consistency check for a developer who chose to write the impl-* manifests. Load whenever that consistency check is wanted.
```

Before applying: the strings these hunks remove or change were searched for in `tests/`. Only `tests/agent-models.spec.js` (section words, kept by hunk 5) and `tests/manifest-skills.spec.js` (needs `manifest-policy`/`verification_tier` in each skill body, kept by hunk 20) depend on the edited files' wording. Parity sensors require each **[mirror]** hunk to be applied to both copies. After applying, run `npm test` (fast tier, which carries the parity and doc-lock sensors) and then `npm run test:all` (this touches agent/skill files that e2e doc-lock specs read).
