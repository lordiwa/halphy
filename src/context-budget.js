// context-budget (TASK-267): measures what halphy loads at session start (orchestrator skill +
// CLAUDE.md + what RESUME FIRST reads) against a token cap, and checks that load does not grow
// with project size. Pure logic; the file reader is injectable. Tokens = ceil(chars / 3.5), no API.
//
// MAINTENANCE: `collectSources` IS the definition of RESUME FIRST's read set. It MUST be updated
// whenever RESUME FIRST changes what it reads (TASK-268 will change it, e.g. to read a history
// index file); a stale read set makes this sensor measure the wrong thing.
//
// Scope decisions:
// - The active task file (tasks/<active_task>.json) counts toward the cap but is NOT part of the
//   growth simulation: one ticket's file does not grow with PROJECT size (500 tickets, thousands of
//   decisions). The "500 tickets" scenario therefore is not simulated; only the history held in
//   the session bundle is.
// - Growth is shape-agnostic over the bundle JSON: non-empty arrays are cloned up to GROWN_ENTRIES;
//   EMPTY arrays/objects are seeded (an empty container the bundle owns is a future growth point);
//   id-keyed maps (objects with >= 3 keys whose values are all objects) gain GROWN_ENTRIES keys;
//   prose strings (>= PROSE_MIN chars, e.g. handoff_summary) are appended to. Short strings
//   (ids, statuses, paths, references) and small fixed-shape objects are treated as fixed-form.

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const TOKEN_CAP = 20000;
export const CHARS_PER_TOKEN = 3.5;
export const GROWTH_TOLERANCE = 0.05; // grown load may exceed baseline by 5% before it counts as growth
export const GROWN_ENTRIES = 3000;
export const PROSE_MIN = 1000;

export const SKILL_REL = 'skills/orchestrator-routing/SKILL.md';
export const CLAUDE_REL = 'CLAUDE.md';

export const estimateTokens = (chars) => Math.ceil(chars / CHARS_PER_TOKEN);

export function defaultReader(root) {
  return (rel) => {
    const p = join(root, rel);
    return existsSync(p) ? readFileSync(p, 'utf8') : null;
  };
}

// RESUME FIRST contract: pointer -> bundle (if active_session_id non-null) -> task (if active_task non-null).
// Returns { sources: [{source,text}], problems: [string], idle: boolean }. Nothing is silently skipped:
// every missing/unparseable piece the contract expects is a named problem.
export function collectSources(read, { pluginRead = null } = {}) {
  const sources = [];
  const problems = [];
  let idle = false;

  const skill = read(SKILL_REL) ?? (pluginRead ? pluginRead(SKILL_REL) : null);
  if (skill == null) problems.push(`MISSING SOURCE: ${SKILL_REL} (not in the repo, nor under the plugin root; pass --plugin-root or set CLAUDE_PLUGIN_ROOT)`);
  else sources.push({ source: SKILL_REL, text: skill });
  const claude = read(CLAUDE_REL);
  if (claude == null) problems.push(`MISSING SOURCE: ${CLAUDE_REL}`);
  else sources.push({ source: CLAUDE_REL, text: claude });

  const pointerText = read('state/session.json');
  if (pointerText == null) return { sources, problems, idle: true };
  sources.push({ source: 'state/session.json', text: pointerText });
  let pointer;
  try { pointer = JSON.parse(pointerText); } catch { problems.push('UNPARSEABLE JSON: state/session.json'); return { sources, problems, idle }; }
  const id = pointer && pointer.active_session_id;
  if (!id) return { sources, problems, idle: true };
  const bundleRel = `state/sessions/${id}/session.json`;
  const bundleText = read(bundleRel);
  if (bundleText == null) { problems.push(`MISSING SOURCE: ${bundleRel} (named by the pointer's active_session_id)`); return { sources, problems, idle }; }
  sources.push({ source: bundleRel, text: bundleText });
  let bundle;
  try { bundle = JSON.parse(bundleText); } catch { problems.push(`UNPARSEABLE JSON: ${bundleRel}`); return { sources, problems, idle }; }
  const task = bundle && bundle.active_task;
  if (!task) return { sources, problems, idle };
  const taskRel = `tasks/${task}.json`;
  const taskText = read(taskRel);
  if (taskText == null) problems.push(`MISSING SOURCE: ${taskRel} (named by the bundle's active_task)`);
  else sources.push({ source: taskRel, text: taskText });
  return { sources, problems, idle };
}

export function measure(read, { cap = TOKEN_CAP, pluginRead = null } = {}) {
  const c = collectSources(read, { pluginRead });
  const sources = c.sources.map(({ source, text }) => ({ source, chars: text.length, tokens: estimateTokens(text.length) }));
  const totalTokens = sources.reduce((n, s) => n + s.tokens, 0);
  return { sources, totalTokens, cap, problems: c.problems, idle: c.idle, ok: c.problems.length === 0 && totalTokens <= cap };
}

const FILLER = 'history entry '.repeat(10);
const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v);

function growValue(v, n) {
  if (typeof v === 'string') return v.length >= PROSE_MIN ? v + ' x'.repeat(n * 20) : v;
  if (Array.isArray(v)) {
    if (!v.length) return Array.from({ length: n }, () => FILLER);
    return Array.from({ length: Math.max(n, v.length) }, (_, i) => growValue(structuredClone(v[i % v.length]), 0));
  }
  if (isPlain(v)) {
    const keys = Object.keys(v);
    if (!keys.length) return Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, FILLER]));
    const out = {};
    for (const k of keys) out[k] = growValue(v[k], n);
    if (keys.length >= 3 && keys.every((k) => isPlain(v[k]))) {
      for (let i = 0; i < n; i++) out[`synthetic-${i}`] = structuredClone(v[keys[i % keys.length]]);
    }
    return out;
  }
  return v;
}

// n = 0 only re-serializes (the baseline), so measured growth is attributable to growth alone.
function growJson(text, n) {
  let obj;
  try { obj = JSON.parse(text); } catch { return text; }
  return JSON.stringify(n > 0 ? growValue(obj, n) : obj, null, 2);
}

// Reader over a synthetic grown project: only the session bundle (project history) is grown.
export function grownReader(read, entries = GROWN_ENTRIES) {
  return (rel) => {
    const t = read(rel);
    if (t != null && /^state\/sessions\/[^/]+\/session\.json$/.test(rel)) return growJson(t, entries);
    return t;
  };
}

export function checkGrowth(read, { tolerance = GROWTH_TOLERANCE, entries = GROWN_ENTRIES, pluginRead = null } = {}) {
  const base = measure(grownReader(read, 0), { pluginRead });
  const grown = measure(grownReader(read, entries), { pluginRead });
  const baseBy = new Map(base.sources.map((s) => [s.source, s.tokens]));
  const growers = grown.sources
    .map((s) => ({ source: s.source, before: baseBy.get(s.source) ?? 0, after: s.tokens }))
    .filter((g) => g.after > g.before * (1 + tolerance))
    .map((g) => ({ ...g, delta: g.after - g.before }));
  return { baseTokens: base.totalTokens, grownTokens: grown.totalTokens, entries, growers, ok: growers.length === 0 };
}

export function runBudgetCheck(read, opts = {}) {
  const m = measure(read, { cap: opts.cap ?? TOKEN_CAP, pluginRead: opts.pluginRead });
  const g = checkGrowth(read, opts);
  const problems = [...m.problems];
  if (m.totalTokens > m.cap) problems.push(`OVER CAP: ${m.totalTokens} tokens > ${m.cap}`);
  for (const x of g.growers) problems.push(`GROWS WITH PROJECT: ${x.source} ${x.before} -> ${x.after} tokens (+${x.delta}) when the session bundle gains ${g.entries} history entries`);
  return { measure: m, growth: g, problems, ok: problems.length === 0 };
}

export function formatReport(r) {
  const lines = ['source'.padEnd(58) + 'chars'.padStart(9) + 'tokens'.padStart(9)];
  for (const s of r.measure.sources) lines.push(s.source.padEnd(58) + String(s.chars).padStart(9) + String(s.tokens).padStart(9));
  if (r.measure.idle) lines.push('idle: no active session (only fixed sources are loaded)');
  lines.push(`TOTAL (as stored on disk): ${r.measure.totalTokens} tokens vs cap ${r.measure.cap}`);
  lines.push(`GROWTH (same basis, both re-serialized; bundle gains ${r.growth.entries} entries): ${r.growth.baseTokens} -> ${r.growth.grownTokens} tokens`);
  for (const p of r.problems) lines.push(p);
  lines.push(r.ok ? 'CONTEXT BUDGET: PASS' : 'CONTEXT BUDGET: FAIL');
  return lines.join('\n');
}
