<!-- Moved verbatim out of SKILL.md (TASK-270). Loaded on demand: SKILL.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see SKILL.md's trigger table. -->

## Deep workflows

The framework ships a `/deep-review` workflow script (materialized into `.claude/workflows/`
by `bin/init.js`). **Claude Code >= 2.1.154 is required**; on Pro plans the Workflows
feature is toggled in `/config`.

### When to offer deep-review

**OFFER** (do not auto-run) deep-review in these situations:
- Release or milestone gates (any ticket that transitions the project to a versioned release).
- Unusually large diffs (more than ~5 files changed, or any change touching security-sensitive
  or auth code regardless of size).
- Explicit human request ("run the deep review", "do a full review", etc.).

**Do NOT offer** for routine per-ticket work — the per-ticket fresh-context `reviewer`
subagent is the load-bearing sensor there. Deep-review COMPLEMENTS it; it never replaces it.

### Human approval

Each Workflow run requires **explicit human approval** — present the intent ("I'd like to run
`/deep-review` with `base=<ref>` and `ticket=<key>`"), and only proceed once the human confirms.
This is Operating Principle #4 applied to Workflows.

### Acting on results

Confirmed **HIGH-severity** findings block the workflow exactly like a HIGH finding from the
`reviewer` subagent: loop back to the Developer with the findings before transitioning any
ticket to `done` or publishing a release.

MEDIUM/LOW findings are surfaced to the human for a disposition decision (fix-now vs. track as
a follow-up ticket).

### Invocation

```
/deep-review base=<git-ref> ticket=<TASK-key>
```

`base` defaults to `origin/main`. `ticket` is optional — omit it for a diff-only review with no
AC-compliance dimension anchored to a ticket.

### When to offer deep-research

The framework also ships a `/deep-research` workflow script for broad research questions that
benefit from multiple angles simultaneously.

**KB-first contract, now graph-tool-backed (TASK-170 — was TASK-035's
read-only baseline):** before considering deep-research, call the
`kb_graph_query` MCP tool (`mcp__plugin_halphy_halphy-tasks__kb_graph_query`)
alongside `kb_lookup` — never hand-read `knowledge/graph/graph.json`.
`kb_graph_query` is the graph's single query surface in BOTH modes:
canonical-first-then-local (`src/graph-sync.js#neighborsCanonicalFirst`) — an
`id` query resolves against the canonical wisearcher brain graph first when
a brain and canonical id are wired in (opt-in/experimental, off by default —
`kb_graph_query` forwards an injected brain but has no `canonicalId` input
today, so every call still resolves via the local fallback in practice; see
src/mcp-server.js's kb_graph_query doc comment), and falls back
to the deterministic local `knowledge/graph/graph.json` projection when the
brain is absent (the default) — so call it regardless of whether the brain is
up. Use `kb_graph_query({ id: 'task-<n>' })` for a ticket's neighbors or
`kb_graph_query({ type: 'decision' })` to enumerate decisions. If the KB
(lookup + graph) answers the question, use that — do not reach for the
workflow.

**A node's `ref` can be `null` (TASK-175/TASK-185/TASK-193):** a returned
node's `ref` is normally a repo-relative path safe to open directly — but
`kb_graph_query` nulls it before returning when the stored value is unsafe to
auto-follow as a path: an absolute path, a `~`/UNC shorthand, a URL scheme
(including a Windows drive letter), a `..` substring anywhere in the string
(not just one flanked by a separator), a literal `%` character anywhere in
the string (percent-encoding is rejected outright, not decoded and
pattern-matched against specific tokens), or leading/trailing whitespace / an
embedded CR or LF. This is a raw string check on the stored value — it does
not decode percent-encoding, normalize the path, or resolve symlinks. That
is a complete boundary for every consumer in this repo today, because every
consumer opens `ref` as a literal repo-relative path with no decoding or
`../`-stripping step first; it would NOT by itself stop an unsafe path built
via a decoding or normalization step this repo doesn't have, so a future
consumer that adds one must not rely on this guard alone. Treat `ref: null`
as "no safe path available," never as an error or as license to guess a
path — fall back to the node's `id`/`label` for context instead of
attempting to open it.

**OFFER** (do not auto-run) deep-research when ALL of the following hold:
- The KB lookup misses (no sufficiently relevant existing knowledge entry).
- The question is broad or touches unfamiliar territory where multiple independent angles are
  warranted (official docs, real-world usage, community pitfalls, and alternatives).
- The question is not answerable by a single targeted search (for narrow targeted questions,
  spawn the `researcher` subagent directly).

**Do NOT offer** for narrow or well-scoped questions, for questions already answered in the KB,
or for routine per-ticket research the `researcher` subagent handles well on its own.

**Human approval:** each Workflow run requires explicit human approval — present the intent
("I'd like to run `/deep-research` with question: `<the question>`") and only proceed once the
human confirms. This is Operating Principle #4 applied to Workflows.

**Results flow into normal researcher outputs:** the deep-research result is not a terminal
output — it feeds the researcher's standard deliverables (skill authoring under `.claude/skills/`
and/or a KB entry under `knowledge/`). The workflow does not bypass the knowledge-management
layer; it accelerates the data-gathering stage.

### deep-research invocation

```
/deep-research <research question as a plain string>
```

Returns `{ summary, key_facts: [{ fact, source, confidence }], gaps, sources }`.
