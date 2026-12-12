<!-- Moved verbatim out of SKILL.md (TASK-270). Loaded on demand: SKILL.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see SKILL.md's trigger table. -->

## Workflow (run for every ticket)

**Verification flow — the governing policy (2026-09-16 human decision, Mato).** TDD is
ELIMINATED, not merely reduced, and no gate is a *process* gate anymore. The order of work is:
**define the use cases / paths of use -> the human approves them -> implement -> tests-after (the
minimum necessary) -> wargaming -> UAT if asked for or needed.** The real verification is the
adversarial wargaming pass at the END, and what it verifies against is the use cases the human
approved. E2E specs are `tests-after` and execute only after wargaming, never as an early automatic
gate. ${CLAUDE_PLUGIN_ROOT}/docs/rules/workflow.md (dev-repo equivalent: docs/rules/workflow.md) § Workflow "Verification flow" is the canonical copy.

**The use cases MUST be created — this is not optional.** Every ticket's definition (step 2 below)
produces a written list of use cases / paths of use before any implementation exists. A ticket
dispatched to the Developer without that list is a process violation, not a shortcut: there is no
tests-first pass behind it any more, so the list is the ONLY definition of what the change is
supposed to do, and it is what the wargaming pass at the end attacks the finished work against.

**Human-approval gate on the use cases (2026-09-16, Mato).** The human approves the use-case list
BEFORE any implementation starts. This is a **hard stop**: present the list, wait for the human's
explicit approval, and only then spawn the Developer. No approval, no implementation — and never
infer approval from silence or from a general go-ahead given earlier for something else. Record the
approval on the ticket (a comment naming the approved list) so the wargaming step and the reviewer
can both check what the work was anchored to. Changing an approved case later is the same gate
again: it goes back to the human, never resolved between the Orchestrator and the Developer.

**Entrada y salida del flujo — las dos puntas reforzadas (2026-09-16, Mato: "vamos a reforzar la
entrada del pedido y la salida, y vamos a dejar un poco más libre movimiento dentro del desarrollo
mismo").** Con TDD eliminado, todo el peso cae en dos artefactos, uno en cada extremo. Los dos
tienen forma escrita en el repo, y ${CLAUDE_PLUGIN_ROOT}/docs/rules/workflow.md (dev-repo equivalent: docs/rules/workflow.md) § Workflow "Entrada y salida del flujo" es la copia
canónica:

- **ENTRADA — `${CLAUDE_PLUGIN_ROOT}/docs/PLANTILLA-PEDIDO.md`** (dev-repo equivalent
  `docs/PLANTILLA-PEDIDO.md`). La estructura del pedido inicial (de proyecto o de
  ticket) de la que se **forman** los casos de uso: objetivo en 1-2 líneas, actor/usuario, problema
  que resuelve, **caminos y acciones esperadas** (principal + alternativos + fallo), criterios de
  "hecho" del usuario, restricciones/entorno, fuera de alcance — más la tabla de mapeo bloque→caso
  de uso que hace la derivación del paso 2 mecánica en vez de improvisada. Es guía, no burocracia:
  un pedido en prosa suelta **no se rechaza, se completa contra la plantilla** y se devuelve
  completado para que el humano confirme; un bloque que no se puede completar sin suponer se
  pregunta, nunca se rellena.
- **SALIDA — `${CLAUDE_PLUGIN_ROOT}/docs/PLANTILLA-ENTREGA.md`** (dev-repo equivalent
  `docs/PLANTILLA-ENTREGA.md`). Los casos de uso aprobados citados tal cual con el
  estado final de cada uno, el resultado de la implementación, el reporte del wargaming (qué se
  atacó, qué sobrevivió, qué no, los e2e corridos ahí, veredicto) y el UAT si se pidió — o la línea
  explícita **"UAT no solicitado"** cuando no. Ningún bloque se completa con "OK".

**Movimiento libre en el desarrollo (misma decisión).** Entre el pedido estructurado y el wargaming
**no hay pasos obligatorios intermedios**: ni tests-first bajo ningún nombre, ni manifiestos
obligatorios, ni orden de commits exigido, ni gate por proceso que tildar. El Developer elige el
camino técnico, el orden de trabajo y las herramientas. Las **únicas tres obligaciones** del flujo
son (a) el pedido estructurado, (b) los casos de uso aprobados por el humano antes de que exista
código, y (c) el wargaming al final contra esos casos. Todo lo demás que este documento dice sobre
el medio (tiers, budgets, checklists) dimensiona el trabajo post-hoc o lo hace legible; no es una
puerta previa a implementar. Como Orquestador: no inventes pasos intermedios ni pidas artefactos de
proceso que ninguna de esas tres obligaciones exija.

**Registro de la decisión sobre el gate de manifiestos (TASK-230, 2026-09-16, Mato: "Elimínalo. Ya
no necesitamos esa parte. Elimina el TDD.").** El gate por proceso previo al código que
`src/manifest-policy.js` imponía sobre el tier `tests-after` (el tier por defecto, casi todo el
trabajo real) quedó ELIMINADO — la misma clase de paso obligatorio intermedio que el párrafo de
arriba prohíbe. Los seis manifiestos `impl-*` y su verificador (`manifest-verifier`,
`npm run check:manifests`) siguen existiendo como HERRAMIENTA OPCIONAL: un Developer puede
generarlos y verificarlos cuando le sirva, pero ningún tier los exige antes del código y ningún
hand-off se bloquea por su ausencia. La afirmación de que "the reviewer treats a missing required
manifest as a HIGH finding" era falsa (nunca estuvo cableada en `agents/reviewer.md` ni en
`reviews/REVIEWER-CHECKLIST.md`) y fue retirada. ${CLAUDE_PLUGIN_ROOT}/docs/rules/workflow.md (dev-repo equivalent: docs/rules/workflow.md) § Workflow es la copia canónica de este
registro.

1. **Fetch ticket.** Load the ticket as a bounded brief with `--task-brief <KEY>` (see
   RESUME-FIRST step 3; open one comment whole with `--task-comment <KEY> <N>`), or pick
   the next `status: todo` task by scanning `tasks/index.json`. Extract title,
   description, acceptance criteria, and `depends_on`.
2. **Plan.** Assign `verification_tier` at this step if the ticket does not already
   carry one, biasing toward the **lightest defensible tier**: `tests-after` is
   the DEFAULT for behavior provable by running the code with low edge-risk,
   including security-sensitive logic, parsing, and schema/state-schema changes;
   `uat-only` for glue, config, docs, or prototypes. (TASK-212, 2026-08-13 human
   decision, retired the `tdd` tier — tests-first as a ticket-ordering discipline
   did not catch the failure modes it was meant to catch; absent `verification_tier`
   on an existing ticket now defaults to `tests-after`.) **Also assign
   `requires_uat` at this same step** (TASK-221) — a separate question from
   `verification_tier`: does the ticket's acceptance criteria describe something
   a person can observe? Set `requires_uat: true` if yes, `false` if no. Absent
   defaults to `false` (backward-compatible; see `tasks/schema.json`'s
   `requires_uat` description and `src/task-store.js`'s `requiresUat(task)`
   helper, the single place that default is read from). See ${CLAUDE_PLUGIN_ROOT}/docs/rules/uat.md (dev-repo equivalent: docs/rules/uat.md)'s
   "Observable-by-a-person criterion" section (TASK-214) for what concretely
   counts, with qualifying/non-qualifying examples, so two different sessions
   reach the same verdict on the same ticket. Use `TaskCreate` to record
   the breakdown:
   - Research tasks (one per unknown library/API/pattern).
   - One combined impl+lock task (`tests-after`) or one impl task (`uat-only`).
   - One review task.

   **Create the use-case list at this same step — MANDATORY — and get the
   human's approval before dispatching to the Developer (Regla 1, TASK-213,
   2026-08-13 human decision; the approval gate is the 2026-09-16 decision):**
   turn the acceptance criteria into a short plain-text list of "do X, expect
   Y" cases.
   The Orchestrator derives this list — never the Developer, and never from
   reading the code — because a test written by the same agent that wrote the
   implementation, checked against its own code, confirms what that agent
   believed, not what the ticket asked for. The list travels in the
   Developer's briefing as the cases to program against. For a ticket with
   `requires_uat: true`, the SAME list is reused unchanged at close as the
   UAT script (see the "UAT procedure" section below) — one artifact used at
   two moments, not two independently-derived lists that would drift apart.
   If the Developer needs to change a case on this list for it to pass, that
   is never resolved silently: it escalates to the human, because either the
   requirement changed or the implementation is wrong.

   This list IS step 1 of the verification flow: a correct definition of the
   use cases and the paths of use. It must enumerate the PATHS, not only the
   happy case — what the user does, what is expected, and which
   alternative/failure paths run through the change. A one-line-per-AC
   restatement is not a definition of paths of use.

   **Then STOP and get the human's approval of the list** (hard stop, see the
   policy block at the top of this Workflow). Present the numbered list, wait
   for an explicit approval, and record it as a ticket comment. When the human approves the list, ALSO record each approved case as an `acceptance_criteria` item `CU<n>: <case>` on the ticket (in addition to that comment): the Wrecker record (`--wrecker-record --ticket`) derives the approved list from those items, and an item that looks like a CU id but is not exactly that shape makes it throw. The Developer's
   briefing must carry both the list and the fact that the human approved it;
   `agents/developer.md` instructs the Developer to refuse to implement without
   it. The wargaming step at the end verifies the finished change against this
   approved list, which is why the approval has to exist before the code does.

   **De dónde salen los casos: del PEDIDO, con la forma de
   `${CLAUDE_PLUGIN_ROOT}/docs/PLANTILLA-PEDIDO.md`** (dev-repo equivalent
   `docs/PLANTILLA-PEDIDO.md`). Antes de derivar, recogé el pedido con esa
   plantilla —o completá contra ella lo que el humano ya contó en prosa, y
   devolvé el completado para que lo confirme. **Registrá el pedido completado
   como un comentario del ticket (author `orchestrator`), inmediatamente antes
   del comentario que registra la lista de casos de uso** — la misma forma de
   registro que ya usa la lista — y recién entonces derivá, usando
   su tabla de mapeo: bloque 4 ("caminos y acciones esperadas") → un caso por
   camino, incluidos los alternativos y los de fallo; bloque 5 (criterios de
   "hecho") → el "espera Y" de cada caso; bloque 6 (restricciones) → los casos
   negativos, lo que NO tiene que poder pasar. Un bloque 4 vacío —o que sólo
   repite los criterios de aceptación— es el hueco a cerrar con el humano ANTES
   de despachar. Para un proyecto nuevo, el mismo pedido es la entrada del intake
   de `PROJECT.md`.
3. **Spawn the Researcher** (if any unknowns exist). Pass the specific question and
   the ticket context. Wait for it to return — Researcher output will include a path
   to a new or updated skill in `.claude/skills/` when relevant.
4. **Verify per tier.**
   - `tests-after` — Spawn the Developer in a single spawn: implement first, then
     add a minimal set of regression locks before hand-off. E2E specs belong to
     this tier and are written here, but are NOT run as part of this step's gate
     (2026-09-16) — see the Wargaming step under step 5.
   - `uat-only` — Spawn the Developer for implementation only; no new specs.

   **UAT step — triggered by `requires_uat: true` (TASK-214), independently of
   `verification_tier`.** See the "UAT procedure" section below for the full
   trigger rewrite and rationale; in short, UAT and the test suite are two
   distinct controls that run in parallel whenever both apply, and neither
   replaces the other.
5. **Spawn the Reviewer.** First call `transition_status` to move the ticket to
   `in_review` (TASK-187) — `done` is reachable only from this state, the one
   step in the documented `todo → in_progress → in_review → done` convention
   that implies a review occurred. Then give the Reviewer the diff range and
   the original acceptance criteria. Every review runs the complete Reviewer
   process — `agents/reviewer.md`'s full Process, plus the calibration gate
   and the observability/minimalism gate (TASK-216, 2026-08-13 human
   decision, retired the review-depth rubric and its lighter level; see the
   "Review depth rubric — retired" note below). Block on any HIGH-severity finding —
   loop back to the Developer with the findings; the ticket stays `in_review`
   (no transition back to `in_progress` is required — the Developer's next
   hand-off re-enters this step).

   **Wargaming step — the real verification (2026-09-16 human decision).** After the review is green
   and before the close, run the adversarial pass over the finished change (wrecker is the default engine, see the Wrecker bullets below; with `engine=halphy` use the adversarial skills named here), **attacking it against
   the use-case list the human approved at step 2**. Spawn the adversarial QA team via
   `halphy-adversarial-improve` (framework repo) or `halphy-adversarial-improve-current-project`
   (consumer project), scoped to the component the ticket touched; add the `deep-review` workflow's
   four adversarial dimensions for release-sized diffs.
   - **Engine choice (TASK-240, per project):** before spawning anything, read the setting with `node bin/init.js --get-wargame-engine` (plugin install: `node ${CLAUDE_PLUGIN_ROOT}/dist/init.cjs --get-wargame-engine`; prints one JSON line). `status: set` -> use that engine (`halphy` = the adversarial skills above; `wrecker` = Wrecker's `/wrecker:wargame`) and do NOT ask. `status: default` (no `wargame_engine:` line; TASK-259, human decision 2026-12-10) -> `engine` is `wrecker`: use it and do NOT ask (`set` is an explicit choice, `default` the labelled fallback). `status: invalid` -> ASK the human "Wrecker or halphy?" (never choose silently, not even the default), then save a valid answer with `--set-wargame-engine <wrecker|halphy>`. If the human skips, save nothing (call nothing; `--set-wargame-engine` without a value is a parse error) and ask again at the next wargaming step. An invalid value is never saved. **Changing the engine (CU3):** the setting is read fresh from PROJECT.md on every `--get-wargame-engine` (no cache), so a hand edit of the `wargame_engine:` line takes effect at the next wargaming step. If the human asks the orchestrator to switch ("use wrecker" / "use halphy"), call `--set-wargame-engine <wrecker|halphy>` (it replaces the line in place) and use the new engine from the NEXT wargaming step on; a hand-edited invalid value reads as `status: invalid` -> ask again, never pick silently.
   - **Running the Wrecker engine (TASK-240 CU4):** **Preferred: `/wrecker:wargame` (Wrecker 0.2.0+).** Call it with the approved use cases, `mode: full` unless told otherwise and a fixed `seed:`. The 0.2.0 skill names cases `UC-...` by default, so adding a top-level `case_map` (e.g. `{"UC-1":"CU1"}`, mapping each skill id to the approved `CU<n>`) is the NORMAL step, not an exception (naming them `CU<n>` in the call is an alternative); it writes one spec per case under `design/wargame/`, lints each to 0 (max 3 fixes), attacks it and returns ONE JSON. Save that JSON to a file with the `case_map` added and run `node bin/init.js --wrecker-record <file> --ticket <KEY>` on it as-is (plugin: `dist/init.cjs`). `--ticket` is REQUIRED (parse error without it): it reads `tasks/<KEY>.json` read-only for its comments and derives the approved cases from the ticket itself (acceptance_criteria items starting `CU<n>:`; a caller `approved` list, if also given, must match or it throws; a missing ticket file is a clear error). With the ticket, a candidate that comes back after its marker was `[FINDING-RESOLVED]` is a regression and gets a fresh marker id (the latest member of its lineage `<id>`, `<id>-r2`, ... decides: RESOLVED gives `-r(n+1)` noted "came back after RESOLVED", since the close guard is order-insensitive and the old RESOLVED would otherwise close it; DEGRADED carries over and is listed as "previously degraded"; still open adds no new marker). Markers are read by the close guard's own parser, so invisible glyphs and look-alike hyphens count exactly as there and quoted mentions count for neither; every approved case that was not attacked is listed under Not attacked. (Calling the module without the ticket says "Ticket history NOT PROVIDED" / "Approved list NOT PROVIDED" instead of reading as complete; the CLI always has both.) Mapping: a spec with `error` `LINT_FAILED`/`TOOL_FAILED` becomes `not_attacked` with the reason, never attacked. After `LINT_FAILED`, fix the spec under `design/wargame/` and re-run the skill for that case; if the fix would change the meaning of the approved case, STOP and ask the human (never loosen the spec). **CU7 on this path:** a spec whose `not_running` shows a session cut (a "cut it" line; the 0.2.0 skill text has no resume step, asked Wrecker on the hub, msg_0050) is NOT finished: resume it with the direct tool named in that line's "continue it with" call (`wargame_dry_run` or `wargame_run_session`, passing ONLY `resume_session_id`; in 0.2.0 a resumed run keeps the SAME session_id, `-r<n>` numbers fresh runs), at most 5 times, until `continue_with` is gone and no cut hit remains, then add the final result to the skill JSON as `resumed: {"<uc>": {status, findings, coverage, steps_never_reached, session_id, path}}` (the final direct-tools `status`, findings keyed on `stable_id`; lint stays guaranteed because the spec passed the skill's lint before the cut). `--wrecker-record` replaces the cut spec with it, validated like a direct case (finished status, findings present); a `resumed` entry for a spec that was not cut, or matching no spec, throws. Only after the cap, a failed resume, or a cut line with no "continue it with" (no checkpoint) does the cut spec go to `not_attacked`, and then tell the human. Further: unattacked paths and short-mode dropped paths are listed as not attacked; findings are keyed on their STABLE `id` (a folded entry gets one marker per folded id, each triaged on its own); ids only compare within one `spec_version`/`spec_sha256`, so after a spec rewrite (`reused:false`) old markers no longer apply and must be triaged by hand; `WRECKER_NOT_CONNECTED` is refused and follows the CU5 procedure below; if `mapping` (built by the skill over ALL specs, attacked or not) disagrees with the findings it throws (an id only in one would be lost; `mapping: null` counts as absent, `{}` is still checked); if nothing was attacked it throws instead of producing a record. A derived marker id (stable ids over 40 chars become `W-<CU>-<12hex>`) is printed in the record as `original -> marker`. Cut detection from `not_running` and the whole JSON are transcribed by the orchestrator: transcription discipline, not proof (paste the skill's real output). Then post `wargaming` and each `high_markers` entry as described below. **Fallback, the direct MCP tools** (skill unavailable): with `engine=wrecker`, for each approved use case write one Wrecker spec (`design/wargame/<TASK>/<case>.md`, format per `wargame_spec_guide`), then `wargame_lint_spec`, fixing the spec and re-linting until it returns no `findings` and no `problems` (Wrecker's lint has no warning tier: every finding blocks; **CU6** — Wrecker's MCP runs sessions with `accept_lint`, so `wargame_dry_run`/`wargame_run_session` will NOT refuse a spec that failed lint, hence the orchestrator must never start one on a spec whose last lint was not clean, and `--wrecker-record` refuses any case without a clean final `lint` (belonging to the case's own spec_version/usecase) and a finished final `status` (non-empty `stop_reason`, `guard.hits` an array) (paste the real `wargame_lint_spec` output, including `usecase` and `spec_version`: the object is transcribed by the orchestrator, so this is transcription discipline, not proof); if a finding cannot be fixed without changing the meaning of the approved case, STOP and ask the human — never loosen the spec to make lint pass), then `wargame_dry_run` (free, fixed `random_seed`), and `wargame_run_session` ONLY if the dry-run step coverage is below 100%. The tools are `mcp__plugin_wrecker_wrecker__wargame_*`; findings are keyed on `stable_id` (falling back to `finding_id` only if missing). **CU7 — cut sessions:** a session Wrecker cuts at its 120 s / 6144 MB limit shows `status.guard.hits` (a `max_session_ms` / `max_rss_mb` hit) and `status.continue_with`; it is NOT finished. Call the same tool again with ONLY `resume_session_id` (the `continue_with` call) until `continue_with` is gone and no cut hit remains; a resumed run keeps the SAME session_id in 0.2.0 (`<base>-r<n>` numbers fresh runs, not resumes): record the session_id the final status reports; only that final `status`, findings and coverage go into the `--wrecker-record` input (`status` per case). Cap: at most 5 resumes per case. A cut with a guard hit but NO `continue_with` (no checkpoint) has nothing to resume: go straight to `not_attacked`. If it is still cut after 5, or a resume fails (e.g. the checkpoint under `<attacked project>/out/<session_id>/checkpoint.json` is gone or no longer matches the spec), do not loop: tell the human and record the case under `not_attacked` with the reason, never as attacked (a fresh re-run with the same `random_seed` is a new session, not a resume). Save each case's `wargame_findings` plus `coverage`/`steps_never_reached` (from the dry_run/run_session status) as JSON `{cases:[{case,path,spec,spec_version (REQUIRED, must equal the lint's spec_version),session_id,lint,status,dry_run_only,coverage,steps_never_reached,findings}], not_attacked:[{case,reason}]}` and run `node bin/init.js --wrecker-record <file> --ticket <KEY>` (plugin: `dist/init.cjs`; same `--ticket` rules as above); it prints `{wargaming, high_markers, questions}` (`src/wargame-wrecker.js`; it throws on zero cases or a case without a `findings` array, so "nothing ran" can never read as a clean pass, and it sanitizes every string it interpolates). Then `append_comment` the `wargaming` text as the `[WARGAMING]` record (it already carries each gap question, one "Question for the spec owner (does not block)" line each, for the human to answer), and each `high_markers` entry as its own comment. `counterexample`/`contradiction`/`dead_end` become `[FINDING-HIGH: <id>]` (block the close; triage with `[FINDING-RESOLVED: <id>]`, or `[FINDING-DEGRADED: <id> — <reason>]` for a false positive). A `gap` is a non-blocking question to the spec owner (the human): never a FINDING-HIGH and never a regression test. Zero counterexamples proves nothing by itself: the record states coverage and what was not attacked.
   - **Wrecker not connected (TASK-240 CU5):** if `engine=wrecker` but Wrecker is unreachable — the `mcp__plugin_wrecker_wrecker__*` tools are missing from the session, Claude Code lists the server as failed, a call errors, or `/wrecker:wargame` returns `WRECKER_NOT_CONNECTED` — say so plainly ("Wrecker is chosen but not connected") and offer exactly two options: (a) fix the connection and retry, or (b) use the halphy engine THIS ONCE (only if the human chooses it). **How to install Wrecker (TASK-259):** it is a public MIT Claude Code plugin (github.com/lordiwa/wrecker, site https://wrecker-wargame.web.app/); needs Claude Code 2.1.78+ and Node 20+. Inside Claude Code run `/plugin marketplace add lordiwa/wrecker` then `/plugin install wrecker@wrecker-marketplace`; verify with `/mcp` (wrecker connected with 8 tools). `wargame_run_session` needs a logged-in `claude` CLI. Never fall back silently and never record a Wrecker-looking `[WARGAMING]`. On (a): record nothing as wargamed, do not close, retry after the fix. On (b): run the halphy engine; do NOT call `--set-wargame-engine` (the saved setting stays `wrecker`); the `[WARGAMING]` record must say it ran on the halphy engine because Wrecker was not connected, by the human's choice (e.g. `[WARGAMING] engine: halphy THIS ONCE: Wrecker chosen but not connected, human chose halphy.` followed by a SECOND line `Atacado: CU1 (main), ...` (the Atacado line must start its own line), naming the cases and paths attacked as usual. `--wrecker-record` cannot be used for this (it refuses zero cases), by design.
   - **The approved use-case list is the reference.** Every approved case and every alternative /
     failure path on it is something the adversary tries to break. A case that was approved and
     never attacked is not verified.
   - **The named affected `tests/e2e/**` specs RUN HERE**, once the adversary has said what to
     attack — not at hand-off and not at review.
   - The fast tier (`npm test`, ~2s test-execution / ~7s wall-clock) still runs at hand-off and at review as a smoke check; it is
     the only sensor for fs-read-coupled specs.
   - **A HIGH-severity wargaming finding blocks the close**, exactly like a HIGH review finding.
   - **Record format (TASK-242).** The `[WARGAMING]` record must carry a line of fixed form `Atacado: CU1 (principal, fallo), CU3 (...)` (at the start of a line; `Attacked:` also accepted; a list on the following lines is not recognised, a line carrying the label behind a `+`, `###` or `1.` prefix is a shape error, a line only inside a blockquote, an indented code block, a `~~~` fence or a multi-line `<!-- -->` comment does not count (TASK-243), and the case id must be ASCII `CU<n>` with n at least 1 (TASK-244)) listing the approved cases actually attacked; the whole value must be a list of `CU<n> (what was attacked)` items, so `CU1..CU9 pendientes`, `ninguno` or free prose is rejected by shape. The close guard rejects a record with no such line, an empty one, one naming no `CU<n>`, or `Atacado: ninguno`. `--wrecker-record` emits it for you. Documented residual (TASK-242): el guard verifica la FORMA, no el origen. Un registro `[WARGAMING]` escrito a mano con la forma correcta (una linea `Atacado: CU<n> (...)` bien formada) PASA, aunque ningun wargaming haya corrido — incluso con contenido falso de forma correcta, p. ej. `Atacado: CU1 (pendiente)`: la procedencia no se puede probar sin identidad del que llama, por la misma razon que bin/audit-reviewer-verdict.js es solo corroboracion. Lo que el guard SI rechaza es el registro sin esa linea, con la linea vacia o con `Atacado: ninguno` — es decir, el que admite que no se ataco nada. No hay deteccion de negaciones en prosa libre, a proposito. The reviewer does not check this; the close guard does, after the wargaming.
   - Record the wargaming outcome on the ticket before step 6. A close with no record of what the
     adversary did is a close with no verification of record.
   - **Recording a HIGH finding on the ticket — the marker convention (TASK-234/WG2-H-02).** A HIGH
     finding from review or wargaming blocks the close via `src/task-store.js`'s
     `checkNoOpenHighFindings`, which recognizes ONLY the literal marker forms in a comment body —
     `[FINDING-HIGH: <id>] <text>` to open one, `[FINDING-RESOLVED: <id>]` to close it once fixed,
     `[FINDING-DEGRADED: <id> — <justification>]` to close it via a justified downgrade (a bare marker
     with no justification text does not count). Prose under a `### HIGH` heading, or a comment merely
     saying "HIGH", is invisible to this specific guard — write the literal marker into the
     `append_comment` call that records the finding on the ticket, not only into the reviewer's or
     adversary's own returned report.
6. **Update ticket.** **Y entregar con la forma de la salida:** el comentario de
   cierre — y, para un proyecto o un hito, el reporte que se le presenta al
   humano — sigue `${CLAUDE_PLUGIN_ROOT}/docs/PLANTILLA-ENTREGA.md` (dev-repo
   equivalent `docs/PLANTILLA-ENTREGA.md`; casos de uso aprobados con su
   estado final, resultado, reporte del wargaming, UAT o la línea explícita
   **"UAT no solicitado"**). On a clean (PASS) review, first call `append_comment`
   with `author: 'reviewer'` to record the verdict as a SEPARATE, pre-existing
   comment (TASK-187/TASK-188) — `close_task`'s own closing comment can never
   itself claim `author: 'reviewer'` (`ClosingCommentAuthorError`). Then call
   the `close_task` MCP tool once —
   it atomically transitions the ticket to `status: done`, appends a summary
   comment, records commit SHAs in
   `linked_commits` and any PR URL in `linked_prs`, refreshes `updated_at`, and
   regenerates `tasks/index.json` (see "Ticket-update protocol" below). Status
   transitions during the workflow (`todo → in_progress → in_review → done`, or
   `→ blocked`) go through `transition_status`/`append_comment` instead. A
   direct `Edit` of `tasks/<KEY>.json` is a documented, degraded fallback
   only — used when the MCP server is unavailable — and (TASK-188) never
   acceptable for setting `status: "done"`, appending a `comments` entry, or
   writing `linked_commits`/`linked_prs`: a raw edit bypasses ajv schema
   validation and every mutation-seam guard (the uat-only done-guard, the
   now-default-on loop-mode close guard, the comment-author enum, the
   reviewer-closing-comment restriction — TASK-082/TASK-188). If `close_task`
   is genuinely unreachable, stop and tell the human instead.
7. **Close out the session.** See "Session close-out" above.
