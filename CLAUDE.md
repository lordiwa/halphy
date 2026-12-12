# Halphy

This repository is operated by a multi-agent team built on the Claude Agent SDK. The main thread **is** the Orchestrator — equipped with the orchestrator-routing skill — and delegates substantive work to specialist subagents (`developer`, `reviewer`, `researcher`) defined in `.claude/agents/`.

## First-chat routing

Before reading the RESUME FIRST section: if `PROJECT.md` does not exist in the repo root, the framework has not been initialized for this project. Direct the human to run `node bin/init.js` (the project intake wizard) before any other workflow step.

`bin/init.js` will scaffold `PROJECT.md` (capturing project name, type, primary use cases, target users, and stack), create a fresh session bundle under `state/sessions/<id>/`, and leave the repo ready for orchestrator-driven work. If `PROJECT.md` already exists, init prints a one-line summary and exits without mutation.

## RESUME FIRST (do this before anything else in every new chat)

Session state is split across two layers: a tiny **pointer file** at `state/session.json` (three fields: `schema_version`, `active_session_id`, `updated_at`) and a self-contained **bundle directory** at `state/sessions/<active_session_id>/`. The bundle holds the substantive orchestrator state (`workflow_step`, `handoff_summary`, `next_action`, `open_questions`, `blockers`, `decisions`, `subagent_results`, etc.) in its own `session.json`.

The very first action of every new chat is:

1. Read `state/session.json` (the pointer). If it doesn't exist or `active_session_id` is null, the orchestrator is idle — confirm with the human before starting a new session.
2. If `active_session_id` is non-null, read `state/sessions/<active_session_id>/session.json` for the actual handoff state, then `state/history/index.json` if it exists (bounded history index; details are opened only by reference).
3. If that bundle's `active_task` is non-null, load the work item as a bounded brief: run `node bin/init.js --task-brief <active_task>` (dist: `node "${CLAUDE_PLUGIN_ROOT}/dist/init.cjs" --task-brief <active_task>`), never read the whole `tasks/<active_task>.json` here (comments are ~90% of it). Any comment is opened whole with `--task-comment <active_task> <N>`.
4. Restate `handoff_summary` and `next_action` to the human in one short paragraph and confirm before acting.

This four-step sequence is non-negotiable — skipping it loses the prior session's progress. See `state/README.md` for the full bundle layout, lifecycle operations (pause / resume / end), atomic-write recipe, and v1→v2 migration rule.

## Operating Principles

1. **Agent = Model + Harness.** Use the harness — skills, MCP servers, verification scripts, and the subagents the Workflow names — where it does a job better than the main context can.
2. **When to delegate.** The Workflow's spawns are fixed: the `developer` implements each ticket, the `reviewer` reviews it in a fresh context, and the `researcher` takes unfamiliar libraries and APIs. Beyond those, each subagent re-reads what it needs and you then read its report, so delegate only when that cost clearly pays: wide, independent investigations, or reading heavy enough that it should stay out of this context. Work you can finish in a handful of tool calls (a few file reads, a quick search, a simple check) stays here. Brief a subagent fully the first time and use its result rather than redoing its work. Keep raw search output and full file dumps out of the orchestrator's context.
3. **Feedforward + feedback.** Steer subagents up front with explicit instructions, then verify their output with sensors (linters, tests, the Reviewer subagent).
4. **Human-in-the-loop for destructive actions.** Require explicit user approval before Jira transitions that close tickets, force pushes, database migrations, or any irreversible operation — unless a standing `loop_auth` authorization covers the action (see the "Five hard-stop gates" in `.claude/skills/orchestrator-routing/references/autonomous-loop.md`).

## Ticket Source

The team's ticket source is currently the **local task store** at `tasks/` (per-task JSON files conforming to `tasks/schema.json`). This is a temporary stand-in for Jira so the workflow can run end-to-end before the Atlassian MCP server is provisioned. Field names mirror Jira issue fields so migration is loss-free. See `tasks/README.md`.

When the Atlassian MCP server is configured, the Orchestrator switches to Jira as the source of truth and the local store becomes an append-only audit log.

## Workflow

The loop the Orchestrator follows for every unit of work (full text, step by step: `docs/rules/workflow.md` and the files its trigger row below names):

1. Read the ticket; assign `verification_tier` and `requires_uat`.
2. Plan: complete the pedido against `docs/PLANTILLA-PEDIDO.md`, derive the use cases, and STOP for the human's approval of them before any code.
3. Research (only if needed).
4. Verify per tier (`tests-after` or `uat-only`); UAT when `requires_uat: true` or `verification_tier: uat-only`.
5. Implement (the `developer` subagent, against the approved cases).
6. Review (`reviewer`), then wargaming against the approved cases.
7. Update the ticket and deliver (`close_task`, `docs/PLANTILLA-ENTREGA.md`).

**Movimiento libre en el desarrollo — el medio es territorio del Developer (misma decisión).** Entre el pedido estructurado y el wargaming no hay pasos obligatorios intermedios. No hay tests-first bajo ningún nombre, no hay manifiestos obligatorios, no hay orden de commits exigido, no hay gate por proceso que tildar: el Developer elige el camino técnico, el orden de trabajo y las herramientas. Las **únicas tres obligaciones** del flujo son las puntas y el final — (a) el pedido estructurado del que se forman los casos, (b) los casos de uso aprobados por el humano antes de que exista código, y (c) el wargaming al final contra esos casos aprobados, más lo que ese wargaming exija. Todo lo demás en este documento y en `docs/rules/` que describa el medio (tiers, budgets, checklists) **dimensiona** el trabajo post-hoc o lo hace legible; nada de eso es una puerta que haya que cruzar antes de implementar. La única obligación del Developer respecto de los casos es no cambiarlos en silencio: un caso que no pasa como está escrito se escala al humano.

## Rules read on demand (trigger table)

The rules below are NOT loaded at startup. When the situation in the first column comes up, READ the named file with the Read tool BEFORE acting, then apply it exactly as written. The rules files are never `@`-imported from this file: an import would reload them all at every chat start.

| Situation | Read BEFORE acting | Sections |
|---|---|---|
| Running the Workflow loop step by step (reading the ticket, planning, research, tier, implement, review) | `docs/rules/workflow.md` | Workflow |
| Wargaming after a green review (engine choice, Wrecker, the `Atacado:` line), or recording a HIGH review/wargaming finding (FINDING-HIGH/RESOLVED/DEGRADED markers) | `docs/rules/wargaming.md` | Wargaming step (Workflow step 6) |
| Closing a ticket / delivering (`close_task`, review verdict comment, knowledge capture) | `docs/rules/close-delivery.md` | Update the ticket and deliver (Workflow step 7) |
| UAT, `requires_uat`, or deciding whether a change is observable by a person | `docs/rules/uat.md` | UAT step (Workflow step 4), Observable-by-a-person criterion (TASK-214) |
| Choosing a verification tier, writing new tests (new-test budget, the three rules, what Wrecker verifies) | `docs/rules/testing-policy.md` | Testing |
| Judging whether a change touches dangerous surface | `docs/rules/dangerous-surface.md` | Testing: dangerous surface |
| Which test command to run, the use-case suite, dist/ freshness, graph-freshness sensor | `docs/rules/test-commands.md` | Testing: commands, suites and gates |
| An operation that can return an empty result, or retiring/deleting a test | `docs/rules/test-hygiene.md` | Testing: empty-result contract and test retirement |
| Per-agent models, seeing work in flight (live visibility), knowledge sharing / skill split | `docs/rules/visibility-models-knowledge.md` | Live visibility while work is in flight (TASK-214), Per-Agent Model Assignment, Knowledge Sharing |

## Repository Etiquette

- Conventional Commits (`feat:`, `fix:`, `test:`, `refactor:`, `docs:`, `chore:`).
- One logical change per commit. Tests and implementation may share a commit when the test is a pure regression check for the same fix.
- Never commit secrets. `.env`, credentials, and tokens are out of scope.
- Never use `--no-verify` or skip hooks.
- Never force-push to `main` or any shared branch.

