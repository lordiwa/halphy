<!-- Moved verbatim out of SKILL.md (TASK-270). Loaded on demand: SKILL.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see SKILL.md's trigger table. -->

## Bundle compaction (rotation)

Before appending a `decisions` or `subagent_results` entry that would push
either array past 15, rotate first: run
`node dist/loop-ctl.cjs compact-bundle --repo-root <repoRoot>` (or import
`compactBundleSession` from `src/bundle-compaction.js` in the dev repo). It
keeps the 15 most-recent-by-`at` entries of each array in `session.json` and
moves everything older into an append-only `archive.jsonl` inside the same
bundle directory — no data loss, and idempotent (a no-op when already within
both caps). Required fields, `mode`, `loop_auth`, and the current
`handoff_summary` are untouched by compaction; only the two arrays rotate.

The SAME command also rotates `loop_state.beta_findings`/`note` (TASK-110)
into the SAME `archive.jsonl` — no second archive — via
`--max-beta-findings`/`--max-note-length`: `beta_findings` keeps the last 15
entries by append order (rotating the head, tagged `type:
'loop_state_beta_finding'`), and an oversized `note` is archived in full
(`type: 'loop_state_note'`, no truncation) with a short rotation marker left
in its place. `current_ticket`, `phase`, `iteration`, `completed_this_run`,
and `run_started_at` — the TASK-084 crash-resume checkpoint fields — are
always preserved verbatim, never rotated.

A knowledge-graph decision node whose `ref` names the bundle's
`session.json` may point at an entry that has since rotated into
`archive.jsonl` — check both files when a referenced decision isn't in
`session.json`'s live `decisions` array. A node whose `ref` carries a
`#<at>` fragment was repointed to `archive.jsonl#<at>` at rotation time so
the fragment keeps resolving to the exact entry.
