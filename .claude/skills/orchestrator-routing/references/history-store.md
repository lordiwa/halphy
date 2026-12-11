## Referenced history store (TASK-268)

Project history (decisions, subagent results, closes, sessions) is NOT kept in the session bundle's
`decisions` / `subagent_results` arrays any more. It lives in `state/history/`:

- `state/history/index.json` - the ROOT INDEX, bounded: the last 15 entries (`recent`, one line + a
  `ref` each), one line per previous month (`periods`, max 24, each with the `ref` of that month's
  index) and one `older` line for everything past that. RESUME FIRST step 2b reads only this file.
- `state/history/<YYYY-MM>/<id>.json` - the DETAIL of one entry, written once, never appended to.
- `state/history/<YYYY-MM>/index.json` - the month's index: entries that rolled out of the root.

### Record (decision, subagent result, close, session)

Write a small JSON file (or pipe it on stdin with `-`) and run
`node bin/init.js --record-history <file|->` (plugin install: `node ${CLAUDE_PLUGIN_ROOT}/dist/init.cjs ...`):

```
{"kind":"decision|subagent_result|close|session","line":"one line, <=120 chars","ticket":"TASK-268","detail":{"decision":"...","rationale":"..."}}
```

It writes ONE detail file, then ONE line in the root index (the oldest lines condense into their
month's index when the root is full). `detail` stays under 16,000 chars: summarize and reference
artifacts by path. Never push into `decisions` / `subagent_results` in a new bundle (old bundles keep
theirs until `--migrate-history` moves them, see below).

### Answer a question about the past (CU3)

"Why was X decided?" / "what did the session of October 2 do?": find the line in the root index's
`recent`; if it is older, open the matching month's `periods[].ref` index, find the line, then open
ONLY that entry's `ref` file. If it is older than the 24 months in `periods`, it is inside the `older` span
(`older.from`..`older.to`): there is no `ref` for it in the root index, so open `state/history/<YYYY-MM>/index.json`
for the month you need (the directories stay on disk), find the line, then open that entry's `ref`. Do not open other detail files. Quote the file; never reconstruct.

### Missing detail (CU6)

If a `ref` points at a file that does not exist, say "no encuentro el detalle" (name the ref) and
stop: never invent the content. `npm run check:history` (or `node bin/init.js --check-history`) lists
every reference that no longer resolves; run it when a reference fails or after moving files.

### One-time migration of an existing project (TASK-269)

A project whose history still sits inside the session bundles (`decisions` / `subagent_results` arrays,
`archive.jsonl`, `lifecycle.log`, `subagent-log.jsonl`) is split ONCE into this store:

- `node bin/init.js --migrate-history --dry-run` - report only (counts, what would be written); writes nothing.
- `node bin/init.js --migrate-history` - migrate. Order: details -> month indexes -> root index -> ledger -> compare
  -> and ONLY THEN the `decisions` / `subagent_results` arrays of every bundle are emptied. `archive.jsonl`,
  `lifecycle.log` and `subagent-log.jsonl` are never touched (they stay as backup). Run it with no other session writing.
- `node bin/init.js --migrate-history --compare` - prove no data was lost: every ledger row resolves and the entry rebuilt
  from the store has the sha256 recorded at migration; live source entries not migrated yet are counted as `pending`.
- Plugin install: `node ${CLAUDE_PLUGIN_ROOT}/dist/init.cjs --migrate-history ...`.

Properties: ids are DETERMINISTIC (kind + timestamp + first 10 hex of sha256 of source label, canonical JSON and
occurrence), so re-running on a migrated project changes nothing and an interrupted run is finished by running it
again, with no duplicates (CU9, CU10) - one accepted exception (TASK-269 N-1, human decision 2026-12-10): if an interrupted run is followed by bundle compaction rotating an already-written entry into archive.jsonl before the re-run, that entry is stored twice (nothing is lost; no sensor flags it). An entry over the 16,000-char detail cap is SPLIT into `<id>-p1..-pN` files
(each its own indexed entry), never cut. Sources: lifecycle entries become kind `session`; archive entries of type `subagent_result` stay
`subagent_result`; any other or unrecognised type is indexed as kind `decision` (the full entry is preserved in the detail). Entries of `subagent-log.jsonl` (raw subagent output, git-ignored on purpose) go to the LOCAL git-ignored area
`state/history-local/` (same layout, own `index.json`), never to the committed store. The committed root index does not
mention the local area at all, so a fresh clone (no `state/history-local/`) passes `check:history`; on a machine that
has it, `check:history` verifies it too. `state/history/migration-ledger.json` (and its local twin) maps each migrated
entry to its source, sha256 and refs; `check:history` walks those refs. `npm test` runs `check:history` over the repo
(`tests/history-refs.spec.js`).
