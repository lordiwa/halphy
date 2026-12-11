<!-- Moved verbatim out of SKILL.md (TASK-270). Loaded on demand: SKILL.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see SKILL.md's trigger table. -->

## Recording decision→task edges at ticket close (TASK-035, id convention fixed by TASK-104)

When a ticket is transitioned to `done`, the orchestrator **must** record the
decisions that shaped the work as typed edges in the knowledge graph
(`knowledge/graph/graph.json`) via `src/knowledge-graph.js`.

### Canonical id shapes (TASK-104 — the canonical reference, identical to the graphify skill's Node Types section; the two sites must never contradict)

| node type          | id shape                     | example                                          |
|--------------------|-------------------------------|---------------------------------------------------|
| `task`             | `task-<digits>`               | `task-104`                                         |
| `decision`         | `decision-<YYYYMMDD>-<slug>`  | `decision-20260704-release-v0-10-0-minor-bump`     |
| `skill`            | `skill-<slug>`                | `skill-graphify`                                   |
| `knowledge_entry`  | `ke-<slug>`                   | `ke-windows-atomic-rename`                         |

`<slug>` is lowercase, hyphen-separated, `[a-z0-9-]+` only — never a raw ISO
timestamp and never an uppercase task key (e.g. `TASK-104`). Derive/validate
mechanically via `canonicalIdPattern`/`isCanonicalId`/`deriveCanonicalId` in
`src/graph-id-migration.js` rather than hand-rolling the convention. On an
`addNode` slug-collision rejection (the id is already in use), add a
distinguishing word to the `<slug>` rather than reusing or overloading the
existing id.

1. For each significant decision of the ticket, read the decisions from the
   referenced history store (TASK-268: `kind: decision` lines in
   `state/history/index.json` `recent`, or the month index; open the detail file
   only when the line is not enough; the ticket of a decision lives only in its detail
   file, so open each `kind: decision` detail to check `ticket` before attributing it). Fallback for an OLD-shape bundle that
   still carries a `decisions` array (not yet migrated by TASK-269): read that
   array instead. Ensure a node of type `decision` exists in the graph (add it with
   `addNode` if absent; id = `decision-<YYYYMMDD>-<slug>` derived from the
   decision's date and a short slug of its description — see
   `deriveCanonicalId` in `src/graph-id-migration.js` for the exact mechanical
   rule; ref = the decision's detail file (or the session bundle path for the old-shape fallback), label = a short description of the
   decision).
2. Ensure a node of type `task` exists for the ticket being closed (add with
   `addNode` if absent; id = `task-<digits>` e.g. `task-104` — lowercase, NOT
   the uppercase Jira-style key `TASK-104`; ref = the task JSON path, label =
   the ticket title).
3. Call `addEdge` with `{ from: <task-id>, to: <decision-id>, relation: 'produced-by' }`
   — read as "the task's scope was produced by the decision" (use `relates-to`
   instead if the decision influenced but did not directly produce the
   ticket's scope) to create the decision-to-task edge in the graph.

This gives future sessions a traversable audit trail: given any task node,
following its outgoing `produced-by` edges to `decision` nodes explains *why*
the work was scoped the way it was.

## Knowledge capture at ticket close (TASK-105)

**Trigger:** at ticket close (Workflow step 7), if the gating review recorded
ANY HIGH-severity finding, or the ticket needed one or more REQUEST-CHANGES
(RC) loops before landing, the Orchestrator writes a draft knowledge entry —
without per-entry human approval. This closes the R16 gap: `auto_consolidate`
(Gate 5) was previously the only knowledge hook, and it silently skipped
knowledge work entirely when granted; capture now happens at every qualifying
close, regardless of whether Gate 5's pause fires this run.

**Write path:** `writeKnowledgeEntry({ repoRoot, entry, draft: true })`
(`src/knowledge.js`). `entry` carries the same required fields as a vetted
entry (`id`, `problem`, `symptoms`, `solution`, `tags`, `projects`,
`created_at`, `last_seen_at`) — schema-validated against
`knowledge/schema.json` before any write, atomically written via
`atomicWriteFile`. The Orchestrator composes `entry` from the ticket key, the
HIGH finding(s) or the RC-loop root cause, and the fix — the same material
already going into the closing comment.

**Unvetted location (AC3 design decision):** drafts land in
`knowledge/proposed/`, a sibling of `knowledge/entries/`, rather than a
`vetted: false` frontmatter flag on shared entries. This needs no
`knowledge/schema.json` change, and `lookupKnowledge` (`src/knowledge.js`)
already only scans `knowledge/entries/` — the directory boundary EXCLUDES
drafts from ranking entirely, by construction, with no extra conditional on
the hot lookup path. Full rationale: `knowledge/schema.md`'s "Draft entries"
section.

**Promotion (batched, at Gate 5 — curator, not scribe):** the human never
approves a draft at write time; that already happened, without approval, at
ticket close. At the consolidation checkpoint (`consolidationGate`,
`src/drive-loop.js` — see Gate 5 below) the human reviews the batch of files
under `knowledge/proposed/` and either promotes one — call
`promoteDraftEntry({ repoRoot, id })` (`src/knowledge.js`, TASK-111 AC2),
which validates and writes the draft to `knowledge/entries/` (internally
`writeKnowledgeEntry({ repoRoot, entry, draft: false })`, so an
already-vetted id collision throws `E_KB_EXISTS` with nothing touched), then
only THEN unlinks the `knowledge/proposed/<id>.md` copy — write-then-unlink
ordered so a crash mid-promotion leaves at worst a duplicate, never a lost
draft — or discards it (delete the file). A promoted entry linked into the
knowledge graph gets graph node id `ke-<slug>` per the canonical id shapes
above — never a raw filename or ticket key.

**KB-first contract, now backed by a real write path (was read-only,
TASK-035):** `lookupKnowledge` remains the mandatory pre-web-search step, run
alongside the `kb_graph_query` MCP tool (TASK-170) for graph context — never
hand-read `knowledge/graph/graph.json`; captured drafts are how the KB grows
without waiting on a human to author an entry from scratch.
