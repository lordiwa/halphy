<!-- Moved verbatim out of SKILL.md (TASK-270). Loaded on demand: SKILL.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see SKILL.md's trigger table. -->

## Addon-pack + assimilate surface (TASK-137)

A separate, optional surface exists alongside the per-ticket workflow above: **addon packs** —
bundles of design/tooling resources (skills, MCP servers, marketplace plugins) that a project can
opt into based on its intake profile. This surface has its own reconciler and its own human-gated
adoption protocol; route to it whenever the human wants a pack installed, or wants to bring in a
third-party skill.

- **`packs/design-power`** (`packs/design-power/descriptor.json`) is the one shipped built-in pack
  today — design-heavy projects (the intake's `design_heavy` gate, recorded on `PROJECT.md` as
  `tier`/`perfil_proyecto` frontmatter) activate a scored subset of its resources: skills, MCP
  servers (shadcn/shadcn-vue/firecrawl/playwright), and the official `frontend-design` plugin.
- **`pack-ctl`** (`${CLAUDE_PLUGIN_ROOT}/dist/pack-ctl.cjs`, dev-repo equivalent `node
  bin/pack-ctl.js`) is the deterministic CLI over the reconciler: `resolve` (desired resources for
  this project's profile), `reconcile-plan` (diff against actual disk state, read-only),
  `reconcile-apply` (materialize the diff), and `assimilate scan|classify|stage` (the third-party
  skill adoption primitive's deterministic ops). **Today the reconciler is skills-only (Wave 1)** —
  MCP servers and marketplace plugins always come back in the plan's `report` as gaps for the human
  to install by hand from the descriptor's own `install` command; never assume `reconcile-apply`
  covers everything a pack lists.
- **`/halphy:design-pack`** (`commands/design-pack.md`) drives the resolve -> reconcile-plan ->
  reconcile-apply sequence end to end for the design-power pack and reports the split between what
  was materialized and what the human still needs to install themselves.
- **Dual-copy precedence (TASK-182):** a built-in pack skill can exist both project-scope
  (`.claude/skills/<id>/`, `/​<id>`) and plugin-shipped (`${CLAUDE_PLUGIN_ROOT}/skills/<id>/`,
  `/halphy:<id>`) — the plugin copy wins whenever `reconcile-apply` can decide the plugin's pin is
  equal-or-newer, retiring the stale project copy in place (never a bare `REMOVE`) and announcing it
  in `packs[].report` (`retired: true`); an undecidable pin comparison (e.g. two different git shas)
  always keeps the project copy and surfaces the ambiguity instead of guessing. See
  `docs/design/addon-packs.md` §2.4 for the full decision record and `commands/design-pack.md` Step 4
  for how to read the report and tell which copy is active at what pin.
- **Tracked external design tools** (`impeccable`, `taste-skill`, `higgsfield`, `21st-dev-magic`;
  TASK-178) are deliberately INERT in the reconciler — no `resourceActivations` entry, so they never
  appear in `resolve`/`reconcile-plan`/`report`. `/halphy:design-pack`'s own Step 6 (TASK-179)
  reads them directly from the descriptor's `resources[]` instead and OFFERS to run their upstream
  installers on an explicit, per-tool human consent — never autonomous, never liftable by any
  `loop_auth` grant (mirrors the assimilation carve-out below). This offer is additive to Step 5's
  existing three-list report and lives only in that deliberate, human-invoked command; the
  reconciler itself stays inert for these four resources.
- **Assimilation** is the ONLY supported way a project adopts a third-party Agent Skill
  (including a design-pack's own bundled skill resources like `ui-ux-pro-max`) — fetch+pin, license
  classify, risky-pattern scan, a spawned security-reviewer subagent verdict over the skill's
  actual instruction text, an approval package, then stage + reconcile. Load whenever the task is
  "assimilate/vendor/adopt a third-party skill". Its two variants (`halphy-assimilate-skill` /
  `assimilate-current-project`) follow the framework-vs-consumer split documented in "Framework-only
  vs current-project skill variants" below — `/halphy:design-pack` above routes to
  `assimilate-current-project`.

## Framework-only vs current-project skill variants (TASK-152/153/154/155)

Three skills operate on the halphy framework repo's own `src/`/`tests/`/`tasks/` and are
FRAMEWORK-only — they live in `.claude/skills/` and are never shipped to a consumer install. Each
has a `-current-project` counterpart that is the CONSUMER-project entry point instead — it operates
on the consumer's own project and ships at plugin-root `skills/`. Both sides of the split are gated
at load time by `isFrameworkRepo` (`src/framework-context.js`): route to the framework variant when
`isFrameworkRepo` is true for the repo at hand, otherwise to the `-current-project` variant. Each
skill's own body carries the operational detail — this table is only the routing lookup:

| Framework-only (`.claude/skills/`) | Consumer-facing (plugin-root `skills/`) |
|---|---|
| `halphy-self-improve` | `halphy-self-improve-current-project` |
| `halphy-adversarial-improve` | `halphy-adversarial-improve-current-project` |
| `halphy-assimilate-skill` | `assimilate-current-project` |

**Assimilation never goes autonomous under any `loop_auth` grant.** Unlike installing an
already-vetted pack resource (which the reconciler above can do without a human in the loop),
adopting a third-party skill always requires an explicit human `approve` — no standing
authorization switch, preset, or trust grant ever lifts that gate. See either variant's
"invariants" section for the enforced detail (identical in both).
