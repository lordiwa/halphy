// src/history-store.js (TASK-268)
// Referenced history store: a BOUNDED root index (the only history RESUME FIRST loads) + ATOMIC
// detail files (one small file per decision / subagent result / close / session) + PERIOD roll-up
// (when the root index fills, its oldest lines condense into their month's index file).
//
// Layout (all under state/history/, project-wide, outside any session bundle so it survives sessions):
//   index.json                      root index: { schema_version, recent[<=MAX_RECENT], periods[<=MAX_PERIODS], older? }
//   <YYYY-MM>/<id>.json             one detail file per entry, written ONCE, never appended to
//   <YYYY-MM>/index.json            period index: every entry rolled out of the root for that month (bounded by time)
// Write order (crash safety): detail file first, then (when rolling) the period index, then the root
// index last, each via tmp+rename. A crash can leave an orphan detail file, never an index line that
// points at nothing. The root index is rewritten, not appended: its size is fixed by the maxItems /
// maxLength bounds below (checked by validateIndex and by the TASK-267 sensor in context-budget.js).

import {
  existsSync, mkdirSync, readFileSync, openSync, closeSync, unlinkSync, statSync, readdirSync,
} from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

import { atomicWriteFile } from './atomic-write.js';

export const MAX_RECENT = 15;
export const MAX_PERIODS = 24;
export const MAX_LINE = 120; // one-line summary of a recent entry
export const MAX_PERIOD_LINE = 110;
export const MAX_REF = 90;
export const MAX_ID = 48;
export const MAX_DETAIL_CHARS = 16000; // a detail file stays "small"; longer bodies must be split or referenced
export const KINDS = ['decision', 'subagent_result', 'close', 'session'];
export const HISTORY_BOUNDED_LISTS = { recent: MAX_RECENT, periods: MAX_PERIODS };
export const HISTORY_DIR_REL = 'state/history';
export const INDEX_REL = 'state/history/index.json';

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const PERIOD_RE = /^\d{4}-\d{2}$/;
// An "area" is one store tree: the committed MAIN one and the git-ignored LOCAL one (TASK-269: private
// subagent-log entries). Same layout and bounds; only the directory (and so the ref prefix) differs.
const mkArea = (dir) => ({ dir, indexRel: `${dir}/index.json`, refRe: new RegExp(`^${dir}/(\\d{4}-\\d{2}/[A-Za-z0-9_.-]+\\.json)\$`) });
export const MAIN_AREA = mkArea('state/history');
export const LOCAL_AREA = mkArea('state/history-local');
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function fail(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

export const emptyIndex = () => ({ schema_version: 1, recent: [], periods: [] });
const oneLine = (s, max) => {
  const t = String(s).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  let cut = max - 1;
  const c = t.charCodeAt(cut - 1);
  if (c >= 0xd800 && c <= 0xdbff) cut--; // never split a surrogate pair
  return `${t.slice(0, cut)}…`;
};
const periodOf = (at) => at.slice(0, 7);

function countsLine(period, counts, max) {
  const parts = KINDS.filter((k) => counts[k] > 0).map((k) => `${counts[k]} ${k}`);
  return oneLine(`${period}: ${parts.join(', ') || '0 entries'}`, max);
}

/** Shape + bound check of a root index object. Returns a list of problem strings ([] = valid). */
export function validateIndex(idx, rel = INDEX_REL, area = MAIN_AREA) {
  const p = [];
  if (!isPlain(idx)) return [`BAD SHAPE: ${rel} is not a JSON object`];
  for (const k of Object.keys(idx)) if (!['schema_version', 'recent', 'periods', 'older'].includes(k)) p.push(`BAD SHAPE: ${rel} has unknown field "${k}" (the root index is bounded; free fields would grow without limit)`);
  if (idx.schema_version !== 1) p.push(`BAD SHAPE: ${rel} schema_version must be 1`);
  for (const [name, max] of Object.entries(HISTORY_BOUNDED_LISTS)) {
    if (!Array.isArray(idx[name])) { p.push(`BAD SHAPE: ${rel} ${name} must be an array`); continue; }
    if (idx[name].length > max) p.push(`OVER BOUND: ${rel} ${name} has ${idx[name].length} entries > maxItems ${max}`);
  }
  const str = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\r\n]/.test(v);
  const refOk = (r) => typeof r === 'string' && r.length <= MAX_REF && area.refRe.test(r);
  const keysIs = (e, keys) => Object.keys(e).length === keys.length && keys.every((k) => Object.hasOwn(e, k));
  for (const e of Array.isArray(idx.recent) ? idx.recent : []) {
    const ok = isPlain(e) && keysIs(e, ['id', 'at', 'kind', 'line', 'ref']) && str(e.id, MAX_ID) && typeof e.at === 'string' && ISO_RE.test(e.at) && KINDS.includes(e.kind) && str(e.line, MAX_LINE) && refOk(e.ref);
    if (!ok) p.push(`BAD ENTRY: ${rel} recent entry ${isPlain(e) ? JSON.stringify(e.id) : '?'} violates id<=${MAX_ID}, ISO at, kind, one-line <=${MAX_LINE} chars, or ref under state/history/`);
  }
  for (const e of Array.isArray(idx.periods) ? idx.periods : []) {
    const ok = isPlain(e) && keysIs(e, ['period', 'line', 'ref']) && typeof e.period === 'string' && PERIOD_RE.test(e.period) && str(e.line, MAX_PERIOD_LINE) && refOk(e.ref);
    if (!ok) p.push(`BAD ENTRY: ${rel} period entry ${isPlain(e) ? JSON.stringify(e.period) : '?'} violates YYYY-MM, one-line <=${MAX_PERIOD_LINE} chars, or ref under state/history/`);
  }
  if (idx.older !== undefined) {
    const o = idx.older;
    const countsOk = isPlain(o) && isPlain(o.counts) && Object.entries(o.counts).every(([k, n]) => KINDS.includes(k) && Number.isInteger(n) && n >= 0);
    if (!(isPlain(o) && keysIs(o, ['from', 'to', 'counts', 'line']) && PERIOD_RE.test(o.from ?? '') && PERIOD_RE.test(o.to ?? '') && countsOk && str(o.line, MAX_PERIOD_LINE * 2))) p.push(`BAD ENTRY: ${rel} older is malformed`);
  }
  return p;
}

const abs = (repoRoot, rel) => join(repoRoot, ...rel.split('/'));

export function readIndex(repoRoot, area = MAIN_AREA) {
  const p = abs(repoRoot, area.indexRel);
  if (!existsSync(p)) return emptyIndex();
  let idx;
  try { idx = JSON.parse(readFileSync(p, 'utf8')); } catch { throw fail('E_HISTORY_INDEX_INVALID', `${area.indexRel} is not valid JSON; refusing to overwrite it`); }
  const problems = validateIndex(idx, area.indexRel, area);
  if (problems.length) throw fail('E_HISTORY_INDEX_INVALID', `${area.indexRel} is invalid; refusing to overwrite it: ${problems.join('; ')}`);
  return idx;
}

// root index: one entry per line so a human diff stays readable; size is fixed by the bounds
export const serializeIndex = (idx) => {
  const row = (x) => `    ${JSON.stringify(x)}`;
  const list = (a) => (a.length ? `[\n${a.map(row).join(',\n')}\n  ]` : '[]');
  const older = idx.older ? `,\n  "older": ${JSON.stringify(idx.older)}` : '';
  return `{\n  "schema_version": 1,\n  "recent": ${list(idx.recent)},\n  "periods": ${list(idx.periods)}${older}\n}\n`;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function withLock(repoRoot, fn, area = MAIN_AREA) {
  const dir = abs(repoRoot, area.dir);
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, 'index.lock');
  for (let i = 0; ; i++) {
    try { closeSync(openSync(lock, 'wx')); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let stale = false;
      try { stale = Date.now() - statSync(lock).mtimeMs > 30000; } catch { /* released meanwhile */ }
      if (stale) { try { unlinkSync(lock); } catch { /* raced */ } continue; }
      if (i >= 100) throw fail('E_HISTORY_LOCKED', `${area.dir}/index.lock is held; try again`);
      await sleep(30);
    }
  }
  try { return await fn(); } finally { try { unlinkSync(lock); } catch { /* already gone */ } }
}

function readPeriodIndex(repoRoot, period, area = MAIN_AREA) {
  const p = abs(repoRoot, `${area.dir}/${period}/index.json`);
  if (!existsSync(p)) return { schema_version: 1, period, counts: {}, entries: [] };
  try { const j = JSON.parse(readFileSync(p, 'utf8')); if (isPlain(j) && Array.isArray(j.entries)) return j; } catch { /* fall through */ }
  throw fail('E_HISTORY_INDEX_INVALID', `${area.dir}/${period}/index.json is unreadable; refusing to overwrite it`);
}

const tally = (entries) => {
  const c = {};
  for (const e of entries) c[e.kind] = (c[e.kind] ?? 0) + 1;
  return c;
};

// Condense `overflow` (the oldest root lines) into their period index files, then fold periods that no longer fit.
async function rollUp(repoRoot, idx, overflow, area = MAIN_AREA) {
  const byPeriod = new Map();
  for (const e of overflow) {
    const k = periodOf(e.at);
    byPeriod.set(k, [...(byPeriod.get(k) ?? []), e]);
  }
  for (const [period, entries] of byPeriod) {
    const pi = readPeriodIndex(repoRoot, period, area);
    const known = new Set(pi.entries.map((e) => e.id));
    const added = entries.filter((e) => !known.has(e.id));
    pi.entries = [...pi.entries, ...added];
    pi.counts = tally(pi.entries);
    const ref = `${area.dir}/${period}/index.json`;
    mkdirSync(abs(repoRoot, `${area.dir}/${period}`), { recursive: true });
    const text = JSON.stringify(pi, null, 1) + '\n';
    if (!existsSync(abs(repoRoot, ref)) || readFileSync(abs(repoRoot, ref), 'utf8') !== text) await atomicWriteFile(abs(repoRoot, ref), text); // before the root: no dangling period line; unchanged bytes are not rewritten (TASK-269 idempotency)
    if (idx.older && period <= idx.older.to) { // backdated into an already-folded span
      for (const [k, n] of Object.entries(tally(added))) idx.older.counts[k] = (idx.older.counts[k] ?? 0) + n;
      if (period < idx.older.from) idx.older.from = period;
      olderLine(idx.older, area);
    } else {
      idx.periods = idx.periods.filter((x) => x.period !== period);
      idx.periods.push({ period, line: countsLine(period, pi.counts, MAX_PERIOD_LINE), ref });
    }
  }
  idx.periods.sort((a, b) => (a.period < b.period ? -1 : 1));
  while (idx.periods.length > MAX_PERIODS) {
    const gone = idx.periods.shift();
    const counts = readPeriodIndexSafe(repoRoot, gone.period, area);
    const o = idx.older ?? { from: gone.period, to: gone.period, counts: {} };
    o.to = gone.period;
    for (const [k, n] of Object.entries(counts)) o.counts[k] = (o.counts[k] ?? 0) + n;
    olderLine(o, area);
    idx.older = o;
  }
}
function olderLine(o, area = MAIN_AREA) {
  o.line = countsLine(`${o.from}..${o.to}`, o.counts, MAX_PERIOD_LINE * 2).concat(` (${area.dir}/<period>/index.json)`).slice(0, MAX_PERIOD_LINE * 2);
}
function readPeriodIndexSafe(repoRoot, period, area = MAIN_AREA) {
  try { return readPeriodIndex(repoRoot, period, area).counts ?? {}; } catch { return {}; }
}

const compactTs = (at) => at.replace(/[-:]/g, '').replace(/\.\d+/, '');

/**
 * Record one history entry: ONE new detail file + ONE new line in the root index (older lines may
 * condense into a period index, which is the roll-up, not growth). Returns { id, ref, rolled }.
 * @param {{ repoRoot: string, kind: string, line: string, detail?: object, ticket?: string, at?: string }} a
 */
export async function recordHistory({ repoRoot, kind, line, detail = {}, ticket, at }) {
  if (!KINDS.includes(kind)) throw fail('E_HISTORY_INPUT', `kind must be one of ${KINDS.join('|')}, got ${JSON.stringify(kind)}`);
  if (typeof line !== 'string' || !line.trim()) throw fail('E_HISTORY_INPUT', 'line (one-line summary) is required');
  if (!isPlain(detail)) throw fail('E_HISTORY_INPUT', 'detail must be a JSON object');
  if (ticket !== undefined && !/^TASK-\d{3,}$/.test(ticket)) throw fail('E_HISTORY_INPUT', 'ticket must look like TASK-123');
  const when = at ?? new Date().toISOString();
  if (typeof when !== 'string' || !ISO_RE.test(when) || Number.isNaN(Date.parse(when))) throw fail('E_HISTORY_INPUT', 'at must be an ISO-8601 UTC timestamp ending in Z');
  const newId = () => `${kind}-${compactTs(when)}-${randomBytes(4).toString('hex')}`;
  const period = periodOf(when);
  const short = oneLine(line, MAX_LINE);
  // the detail keeps the FULL original line (the index keeps the short one): nothing is lost to truncation
  const bodyFor = (id) => JSON.stringify({ id, kind, at: when, ...(ticket ? { ticket } : {}), line: line.trim(), detail }, null, 2) + '\n';
  const body = bodyFor(newId());
  if (body.length > MAX_DETAIL_CHARS) throw fail('E_HISTORY_DETAIL_TOO_LARGE', `detail file would be ${body.length} chars > ${MAX_DETAIL_CHARS}; keep it small (summarize, reference artifacts by path)`);

  return withLock(repoRoot, async () => {
    const idx = readIndex(repoRoot); // throws on a corrupt index BEFORE anything is written
    mkdirSync(abs(repoRoot, `${HISTORY_DIR_REL}/${period}`), { recursive: true });
    // details are written ONCE: under the lock, pick an id whose file does not exist yet (never overwrite)
    let id = newId();
    let ref = `${HISTORY_DIR_REL}/${period}/${id}.json`;
    for (let n = 0; existsSync(abs(repoRoot, ref)); n++) {
      if (n >= 20) throw fail('E_HISTORY_ID_COLLISION', 'could not allocate a free detail id after 20 tries');
      id = newId();
      ref = `${HISTORY_DIR_REL}/${period}/${id}.json`;
    }
    await atomicWriteFile(abs(repoRoot, ref), bodyFor(id)); // 1. detail first
    idx.recent.push({ id, at: when, kind, line: short, ref });
    idx.recent.sort((a, b) => (Date.parse(a.at) - Date.parse(b.at)) || (a.id < b.id ? -1 : 1));
    const overflow = idx.recent.splice(0, Math.max(0, idx.recent.length - MAX_RECENT));
    if (overflow.length) await rollUp(repoRoot, idx, overflow); // 2. period indexes
    await atomicWriteFile(abs(repoRoot, INDEX_REL), serializeIndex(idx)); // 3. root index last
    return { id, ref, rolled: overflow.length };
  });
}

/**
 * TASK-269: import entries with caller-chosen, DETERMINISTIC ids (the one-time migration). Same write
 * order as recordHistory (details, then period indexes, then the root last) so a crash leaves orphan
 * details at worst. Idempotent: a detail file that already exists with identical bytes is skipped, one
 * with different bytes is a conflict (never overwritten); an entry already in the root or in a month
 * index is not added twice; unchanged files are not rewritten.
 * @param {{ repoRoot: string, area?: object, entries: Array<{id:string, at:string, kind:string, line:string, body:string}>, afterDetails?: Function }} a
 * @returns {Promise<{ wrote: number, skipped: number, added: number }>}
 */
export async function importEntries({ repoRoot, area = MAIN_AREA, entries, afterDetails }) {
  for (const e of entries) {
    if (!KINDS.includes(e.kind) || !ISO_RE.test(e.at) || e.id.length > MAX_ID || !/^[A-Za-z0-9_.-]+$/.test(e.id)) throw fail('E_HISTORY_INPUT', `bad import entry ${JSON.stringify(e.id)}`);
    if (e.body.length > MAX_DETAIL_CHARS) throw fail('E_HISTORY_DETAIL_TOO_LARGE', `import entry ${e.id} is ${e.body.length} chars > ${MAX_DETAIL_CHARS}; split it first`);
  }
  return withLock(repoRoot, async () => {
    const idx = readIndex(repoRoot, area); // throws on a corrupt index BEFORE anything is written
    const refOf = (e) => `${area.dir}/${periodOf(e.at)}/${e.id}.json`;
    let wrote = 0; let skipped = 0;
    for (const e of entries) { // 1. every detail first
      const p = abs(repoRoot, refOf(e));
      if (existsSync(p)) {
        if (readFileSync(p, 'utf8') !== e.body) throw fail('E_HISTORY_ID_CONFLICT', `${refOf(e)} already exists with different content; refusing to overwrite it`);
        skipped++;
        continue;
      }
      mkdirSync(abs(repoRoot, `${area.dir}/${periodOf(e.at)}`), { recursive: true });
      await atomicWriteFile(p, e.body);
      wrote++;
    }
    if (afterDetails) await afterDetails();
    const inRoot = new Set(idx.recent.map((x) => x.id));
    const inMonth = new Set();
    const histDir = abs(repoRoot, area.dir);
    for (const d of existsSync(histDir) ? readdirSync(histDir) : []) {
      if (PERIOD_RE.test(d) && existsSync(abs(repoRoot, `${area.dir}/${d}/index.json`)) ) for (const x of readPeriodIndex(repoRoot, d, area).entries) inMonth.add(x.id);
    }
    const row = (e) => ({ id: e.id, at: e.at, kind: e.kind, line: oneLine(e.line, MAX_LINE), ref: refOf(e) });
    const fresh = entries.filter((e) => !inRoot.has(e.id) && !inMonth.has(e.id)).map(row);
    const reconcile = entries.filter((e) => !inRoot.has(e.id) && inMonth.has(e.id)).map(row); // month index written, root not (interrupted run)
    idx.recent.push(...fresh);
    idx.recent.sort((a, b) => (Date.parse(a.at) - Date.parse(b.at)) || (a.id < b.id ? -1 : 1));
    const overflow = idx.recent.splice(0, Math.max(0, idx.recent.length - MAX_RECENT));
    const roll = [...overflow, ...reconcile];
    if (roll.length) await rollUp(repoRoot, idx, roll, area); // 2. period indexes
    const text = serializeIndex(idx);
    const rootP = abs(repoRoot, area.indexRel);
    if (!existsSync(rootP) || readFileSync(rootP, 'utf8') !== text) await atomicWriteFile(rootP, text); // 3. root index last
    return { wrote, skipped, added: fresh.length };
  }, area);
}

/**
 * Sensor over ONE area: every reference in its root index and in each period index must resolve to a file.
 * Returns { ok, problems, checked, empty }; an absent area is ok (nothing recorded yet).
 */
function verifyArea(repoRoot, area) {
  const problems = [];
  let checked = 0;
  const p = abs(repoRoot, area.indexRel);
  if (!existsSync(p)) return { ok: true, problems, checked, empty: true };
  let idx;
  try { idx = JSON.parse(readFileSync(p, 'utf8')); } catch { return { ok: false, problems: [`UNPARSEABLE JSON: ${area.indexRel}`], checked }; }
  problems.push(...validateIndex(idx, area.indexRel, area));
  const need = (ref, who) => {
    checked++;
    if (typeof ref !== 'string' || !area.refRe.test(ref) || !existsSync(abs(repoRoot, ref))) problems.push(`MISSING DETAIL: ${ref} (named by ${who}) - the file does not exist or moved`);
  };
  for (const e of Array.isArray(idx?.recent) ? idx.recent : []) if (isPlain(e)) need(e.ref, `${area.indexRel} recent entry ${e.id}`);
  const seenMonths = new Set();
  const walkMonth = (rel) => {
    if (seenMonths.has(rel)) return null;
    seenMonths.add(rel);
    let pi;
    try { pi = JSON.parse(readFileSync(abs(repoRoot, rel), 'utf8')); } catch { problems.push(`UNPARSEABLE JSON: ${rel}`); return null; }
    for (const x of Array.isArray(pi?.entries) ? pi.entries : []) need(x?.ref, `${rel} entry ${x?.id}`);
    return Array.isArray(pi?.entries) ? pi.entries.length : 0;
  };
  for (const e of Array.isArray(idx?.periods) ? idx.periods : []) {
    if (!isPlain(e)) continue;
    need(e.ref, `${area.indexRel} period ${e.period}`);
    if (typeof e.ref === 'string' && area.refRe.test(e.ref) && existsSync(abs(repoRoot, e.ref))) {
      walkMonth(e.ref);
    }
  }
  // spans folded into `older`: walk every month index on disk, then check the counted entries are all still there
  const histDir = abs(repoRoot, area.dir);
  const onDisk = new Map();
  for (const d of existsSync(histDir) ? readdirSync(histDir) : []) {
    const rel = `${area.dir}/${d}/index.json`;
    if (PERIOD_RE.test(d) && existsSync(abs(repoRoot, rel))) onDisk.set(d, walkMonth(rel));
  }
  if (isPlain(idx?.older) && isPlain(idx.older.counts) && PERIOD_RE.test(idx.older.from ?? '') && PERIOD_RE.test(idx.older.to ?? '')) {
    const counted = Object.values(idx.older.counts).reduce((a, n) => a + (Number.isInteger(n) ? n : 0), 0);
    let found = 0;
    for (const [d, n] of onDisk) if (d >= idx.older.from && d <= idx.older.to && n) found += n;
    if (found < counted) problems.push(`MISSING PERIOD INDEX: older (${idx.older.from}..${idx.older.to}) counts ${counted} entries but only ${found} are listed in the month indexes on disk (a ${area.dir}/<YYYY-MM>/index.json is missing or truncated)`);
  }
  // TASK-269: the migration ledger names every migrated detail by ref; each must still resolve
  const ledgerRel = `${area.dir}/${LEDGER_NAME}`;
  if (existsSync(abs(repoRoot, ledgerRel))) {
    let led = null;
    try { led = JSON.parse(readFileSync(abs(repoRoot, ledgerRel), 'utf8')); } catch { problems.push(`UNPARSEABLE JSON: ${ledgerRel}`); }
    if (led) for (const [id, r] of Object.entries(isPlain(led.entries) ? led.entries : {})) for (const ref of Array.isArray(r?.refs) ? r.refs : []) need(ref, `${ledgerRel} entry ${id}`);
  }
  return { ok: problems.length === 0, problems, checked };
}
export const LEDGER_NAME = 'migration-ledger.json';

/**
 * CU6 sensor: every reference in the committed store (root index, period indexes, migration ledger) must
 * resolve to a file, and so must every reference in the LOCAL git-ignored store when it exists on this
 * machine. A clean checkout has no local store: that is not a failure (it is reported as local.present=false).
 * Returns { ok, problems, checked, empty?, local }.
 */
export function verifyHistory(repoRoot) {
  const main = verifyArea(repoRoot, MAIN_AREA);
  const local = verifyArea(repoRoot, LOCAL_AREA);
  const problems = [...main.problems, ...local.problems];
  const out = { ok: problems.length === 0, problems, checked: main.checked + local.checked, local: { present: !local.empty, checked: local.checked } };
  if (main.empty && local.empty) out.empty = true;
  return out;
}
