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
theirs until TASK-269 migrates them).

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
