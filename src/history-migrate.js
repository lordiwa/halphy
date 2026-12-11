// src/history-migrate.js (TASK-269)
// One-time, repeatable migration of the history that lives inside session bundles into the referenced
// history store of TASK-268 (src/history-store.js), without losing anything.
//
// Sources, per bundle under state/sessions/<id>/:
//   session.json  decisions[] / subagent_results[]   -> kind decision / subagent_result   (committed store)
//   archive.jsonl rotated entries of those arrays      -> kind decision / subagent_result   (committed store)
//   lifecycle.log one JSON line per lifecycle event    -> kind session                      (committed store)
//   subagent-log.jsonl raw subagent output (git-ignored on purpose, see .gitignore)
//                                                      -> kind subagent_result              (LOCAL git-ignored store,
//                                                         state/history-local/, same layout, own index)
//
// Design (the properties CU7-CU10 rest on):
//  - DETERMINISTIC ids: id = <kind>-<compact at>-<first 10 hex of sha256(source label + canonical JSON of the
//    entry + occurrence number)>. The same source entry always maps to the same id and the same bytes, so a
//    re-run finds its own work already there (CU9) and a half-finished run is completed, never doubled (CU10).
//  - Entries whose detail would exceed MAX_DETAIL_CHARS are SPLIT, never cut: the canonical JSON text is chunked
//    into <id>-p1..-pN detail files (each its own indexed entry); reassembling the chunks gives the entry back.
//  - A LEDGER per store (migration-ledger.json) records, per migrated entry, its source label, the sha256 of its
//    canonical JSON and the refs holding it. It is what lets us still prove "nothing was lost" after the bundle
//    arrays have been emptied (CU8), and check:history walks its refs (CU6).
//  - Order of writes: details -> month indexes -> root index -> ledger -> verification -> ONLY THEN the bundle
//    arrays are emptied (last step). An interruption before that leaves every original untouched (CU10).
//    archive.jsonl, lifecycle.log, subagent-log.jsonl are never modified.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

import { atomicWriteFile } from './atomic-write.js';
import { bundleDirFor, listBundles, bundleSessionPath, writeBundleSession } from './bundle.js';
import { importEntries, verifyHistory, MAIN_AREA, LOCAL_AREA, LEDGER_NAME, MAX_DETAIL_CHARS, MAX_LINE } from './history-store.js';

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const compactTs = (at) => at.replace(/[-:]/g, '').replace(/\.\d+/, '');
const flat = (s, max) => {
  const t = String(s).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  let cut = max - 1;
  const c = t.charCodeAt(cut - 1);
  if (c >= 0xd800 && c <= 0xdbff) cut--;
  return `${t.slice(0, cut)}…`;
};
const CHUNK_START = 6000;

function sessionStartIso(sessionId) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/.exec(sessionId);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : '1970-01-01T00:00:00Z';
}

function readLines(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split(/\r?\n/).filter((l) => l.trim() !== '').map((l) => { try { return JSON.parse(l); } catch { return { raw: l }; } });
}

function summaryOf(tag, e) {
  let who = ''; let text = '';
  if (isPlain(e)) {
    who = e.agent ?? e.agent_type ?? e.ticket ?? '';
    text = e.decision ?? e.summary ?? e.last_assistant_message ?? e.handoff_message ?? (e.op ? `${e.op} ${e.from_step ?? ''}->${e.to_step ?? ''}` : '') ?? '';
    if (!text && typeof e.raw === 'string') text = e.raw;
    if (!text) text = JSON.stringify(e);
  } else text = JSON.stringify(e);
  return flat(`[${tag}] ${who} ${text}`, MAX_LINE - 12);
}

/** Pull every migratable item out of every bundle. Returns [{ session, file, tag, kind, area, items: [entry] }]. */
export function collectItems(repoRoot) {
  const groups = [];
  for (const sid of listBundles(repoRoot).sort()) {
    const dir = bundleDirFor(repoRoot, sid);
    let bundle = null;
    try { bundle = JSON.parse(readFileSync(bundleSessionPath(repoRoot, sid), 'utf8')); } catch { /* no/unreadable session.json: nothing to take from it */ }
    for (const [field, kind] of [['decisions', 'decision'], ['subagent_results', 'subagent_result']]) {
      if (isPlain(bundle) && Array.isArray(bundle[field])) groups.push({ session: sid, file: `session.json#${field}`, tag: field, kind, area: MAIN_AREA, items: bundle[field] });
    }
    const arch = readLines(join(dir, 'archive.jsonl'));
    if (arch.length) groups.push({ session: sid, file: 'archive.jsonl', tag: 'archive', kind: null, area: MAIN_AREA, items: arch });
    const life = readLines(join(dir, 'lifecycle.log'));
    if (life.length) groups.push({ session: sid, file: 'lifecycle.log', tag: 'lifecycle', kind: 'session', area: MAIN_AREA, items: life });
    const sub = readLines(join(dir, 'subagent-log.jsonl'));
    if (sub.length) groups.push({ session: sid, file: 'subagent-log.jsonl', tag: 'subagent-log', kind: 'subagent_result', area: LOCAL_AREA, items: sub });
  }
  return groups;
}

function chunkText(text, size) {
  const out = [];
  for (let i = 0; i < text.length;) {
    let end = Math.min(text.length, i + size);
    const c = text.charCodeAt(end - 1);
    if (end < text.length && c >= 0xd800 && c <= 0xdbff) end--; // never split a surrogate pair
    out.push(text.slice(i, end));
    i = end;
  }
  return out;
}

/** The plan: one unit per source entry, each with the 1..N detail files that hold it. Pure; reads only. */
export function buildPlan(repoRoot) {
  const units = [];
  for (const g of collectItems(repoRoot)) {
    const label = `${g.session}/${g.file}`;
    const seen = new Map();
    g.items.forEach((entry) => {
      const canon = JSON.stringify(entry);
      const occ = seen.get(canon) ?? 0;
      seen.set(canon, occ + 1);
      const kind = g.kind ?? (isPlain(entry) && entry.type === 'subagent_result' ? 'subagent_result' : 'decision');
      const rawAt = isPlain(entry) ? (entry.at ?? entry.captured_at) : undefined;
      const okAt = typeof rawAt === 'string' && ISO_RE.test(rawAt) && !Number.isNaN(Date.parse(rawAt));
      const at = okAt ? rawAt : sessionStartIso(g.session);
      const hash = sha(`${label}\0${canon}\0${occ}`).slice(0, 10);
      const baseId = `${kind}-${compactTs(at)}-${hash}`;
      const line = summaryOf(g.tag, entry);
      // no array position in the body: a bundle array shifts (compaction rotates the oldest out), the body must not (CU10)
      const source = { session: g.session, file: g.file, ...(okAt ? {} : { at_fallback: 'session start' }) };
      const mk = (id, lineText, detail) => ({ id, at, kind, line: lineText, body: `${JSON.stringify({ id, kind, at, line: lineText, detail }, null, 2)}\n` });
      let entries = [mk(baseId, line, { source, entry })];
      if (entries[0].body.length > MAX_DETAIL_CHARS) {
        for (let size = CHUNK_START; ; size = Math.floor(size / 2)) {
          const chunks = chunkText(canon, size);
          entries = chunks.map((chunk, k) => mk(`${baseId}-p${k + 1}`, `${flat(line, MAX_LINE - 14)} (${k + 1}/${chunks.length})`, { source, part: { k: k + 1, n: chunks.length, of: baseId }, chunk }));
          if (entries.every((e) => e.body.length <= MAX_DETAIL_CHARS) || size < 64) break;
        }
      }
      units.push({ baseId, label, area: g.area, kind, sha256: sha(canon), entries, field: g.file });
    });
  }
  return units;
}

const ledgerRel = (area) => `${area.dir}/${LEDGER_NAME}`;
const absOf = (repoRoot, rel) => join(repoRoot, ...rel.split('/'));
function readLedger(repoRoot, area) {
  const p = absOf(repoRoot, ledgerRel(area));
  if (!existsSync(p)) return { schema_version: 1, entries: {} };
  const j = JSON.parse(readFileSync(p, 'utf8'));
  if (!isPlain(j) || !isPlain(j.entries)) throw new Error(`${ledgerRel(area)} is malformed; refusing to overwrite it`);
  return j;
}
const serializeLedger = (led) => `{\n"schema_version": 1,\n"entries": {\n${Object.keys(led.entries).sort().map((k) => `${JSON.stringify(k)}: ${JSON.stringify(led.entries[k])}`).join(',\n')}\n}\n}\n`;
const refsOf = (area, unit) => unit.entries.map((e) => `${area.dir}/${e.at.slice(0, 7)}/${e.id}.json`);

/** Rebuild the original entry from the store (single file, or its chunks in order). Throws with the reason when it cannot. */
function readBack(repoRoot, refs) {
  const docs = refs.map((r) => {
    const p = absOf(repoRoot, r);
    if (!existsSync(p)) throw new Error(`MISSING DETAIL: ${r}`);
    return JSON.parse(readFileSync(p, 'utf8'));
  });
  if (docs.length === 1 && !docs[0].detail?.part) return docs[0].detail.entry;
  const parts = docs.map((d) => d.detail?.part && { k: d.detail.part.k, n: d.detail.part.n, chunk: d.detail.chunk });
  if (parts.some((x) => !x) || parts.some((x, i) => x.k !== i + 1 || x.n !== docs.length)) throw new Error('PARTS INCOMPLETE');
  return JSON.parse(parts.map((x) => x.chunk).join(''));
}

/**
 * CU8: prove every migrated entry is reachable by reference and content-equal to its source.
 *  - every ledger row resolves and its entry, rebuilt from the store, has the sha256 recorded at migration time
 *    (this still holds after the bundle arrays were emptied);
 *  - every entry still present in a live source (archive, logs, arrays not yet emptied) has a ledger row;
 *  - the store passes check:history.
 * Any live entry without a ledger row is a problem (counted as `pending`; a never-migrated project fails), and so is
 * a store whose ledger is gone. With `plan` given, that snapshot is what is checked.
 */
export function compareHistory(repoRoot, { plan = null } = {}) {
  const problems = [];
  const live = plan ?? buildPlan(repoRoot);
  const ledgers = new Map([[MAIN_AREA, readLedger(repoRoot, MAIN_AREA)], [LOCAL_AREA, readLedger(repoRoot, LOCAL_AREA)]]);
  let pending = 0; let verified = 0;
  for (const u of live) {
    const row = ledgers.get(u.area).entries[u.baseId];
    if (!row) { pending++; problems.push(`NOT MIGRATED: ${u.label} entry ${u.baseId} has no ledger row${plan ? '' : ' (run --migrate-history)'}`); }
  }
  for (const area of [MAIN_AREA, LOCAL_AREA]) {
    if (existsSync(absOf(repoRoot, area.indexRel)) && !existsSync(absOf(repoRoot, ledgerRel(area)))) problems.push(`LEDGER MISSING: ${area.dir} has a store but ${ledgerRel(area)} does not exist, so what was migrated cannot be proven`);
  }
  for (const [area, led] of ledgers) {
    for (const [id, row] of Object.entries(led.entries)) {
      try {
        const entry = readBack(repoRoot, row.refs);
        if (sha(JSON.stringify(entry)) !== row.sha256) problems.push(`CONTENT DIFFERS: ${id} (${row.src}) rebuilt from ${row.refs[0]} does not match the sha256 recorded at migration`);
        else verified++;
      } catch (e) { problems.push(`${e.message} (ledger ${ledgerRel(area)} entry ${id}, ${row.src})`); }
    }
  }
  const h = verifyHistory(repoRoot);
  problems.push(...h.problems);
  return { ok: problems.length === 0, problems, counts: { source_entries: live.length, verified, pending, references_checked: h.checked } };
}

/**
 * Run (or, with dryRun, report) the migration. Returns a report; never throws away data: on any failure
 * before the last step the bundle arrays are still untouched and the same command can simply be run again.
 * @param {{ repoRoot: string, dryRun?: boolean, hook?: (step: string) => (void|Promise<void>) }} a
 */
export async function migrateHistory({ repoRoot, dryRun = false, hook = async () => {} }) {
  const plan = buildPlan(repoRoot);
  const count = (area) => plan.filter((u) => u.area === area);
  const missing = plan.filter((u) => refsOf(u.area, u).some((r) => !existsSync(absOf(repoRoot, r))));
  const report = {
    dry_run: dryRun,
    source_entries: plan.length,
    committed_store: count(MAIN_AREA).length,
    local_store: count(LOCAL_AREA).length,
    split_entries: plan.filter((u) => u.entries.length > 1).length,
    detail_files: plan.reduce((n, u) => n + u.entries.length, 0),
    to_write: missing.length,
    array_entries_to_empty: 0,
    emptied: [],
    failed: [],
    ok: true,
  };
  const bundleArrays = (sid) => { try { return JSON.parse(readFileSync(bundleSessionPath(repoRoot, sid), 'utf8')); } catch { return null; } };
  const migratedShas = new Set(plan.map((u) => u.sha256));
  for (const sid of listBundles(repoRoot)) {
    const b = bundleArrays(sid);
    if (isPlain(b)) for (const f of ['decisions', 'subagent_results']) if (Array.isArray(b[f])) report.array_entries_to_empty += b[f].filter((e) => migratedShas.has(sha(JSON.stringify(e)))).length;
  }
  if (dryRun) return report;

  for (const area of [MAIN_AREA, LOCAL_AREA]) {
    const entries = plan.filter((u) => u.area === area).flatMap((u) => u.entries);
    if (!entries.length) continue;
    await importEntries({ repoRoot, area, entries, afterDetails: () => hook(`details:${area.dir}`) });
    await hook(`indexed:${area.dir}`);
  }
  for (const area of [MAIN_AREA, LOCAL_AREA]) {
    const units = plan.filter((u) => u.area === area);
    if (!units.length) continue;
    const led = readLedger(repoRoot, area);
    for (const u of units) led.entries[u.baseId] = { src: u.label, sha256: u.sha256, refs: refsOf(area, u) };
    const text = serializeLedger(led);
    const p = absOf(repoRoot, ledgerRel(area));
    if (!existsSync(p) || readFileSync(p, 'utf8') !== text) await atomicWriteFile(p, text);
  }
  await hook('ledger');
  const cmp = compareHistory(repoRoot, { plan });
  if (!cmp.ok) { const e = new Error(`history migration verification failed; the bundle arrays were NOT emptied: ${cmp.problems.slice(0, 5).join(' | ')}`); e.code = 'E_MIGRATION_VERIFY'; e.problems = cmp.problems; throw e; }
  await hook('verified');
  // LAST step: empty the arrays, keeping any entry that is not provably in the store (e.g. appended meanwhile)
  const inStore = new Set(Object.values(readLedger(repoRoot, MAIN_AREA).entries).map((r) => r.sha256));
  for (const sid of listBundles(repoRoot).sort()) {
    const b = bundleArrays(sid);
    if (!isPlain(b)) continue;
    let changed = false;
    const next = { ...b };
    for (const f of ['decisions', 'subagent_results']) {
      if (!Array.isArray(b[f]) || b[f].length === 0) continue;
      next[f] = b[f].filter((e) => !inStore.has(sha(JSON.stringify(e))));
      if (next[f].length !== b[f].length) changed = true;
    }
    if (!changed) continue;
    try { await writeBundleSession(repoRoot, sid, next); report.emptied.push(sid); } catch (e) { report.failed.push({ session: sid, code: e.code ?? null, error: String(e.message).slice(0, 300) }); } // one bad bundle must not stop the others
  }
  report.ok = report.failed.length === 0;
  report.after = compareHistory(repoRoot).counts;
  return report;
}
