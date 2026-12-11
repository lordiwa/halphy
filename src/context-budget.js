// context-budget (TASK-267): measures what halphy loads at session start (orchestrator skill +
// CLAUDE.md + what RESUME FIRST reads) against a token cap, and checks that load does not grow
// with project size. Pure logic; the file reader is injectable. Tokens = ceil(chars / CHARS_PER_TOKEN), no API.
//
// MAINTENANCE: `collectSources` IS the definition of RESUME FIRST's read set. It MUST be updated
// whenever RESUME FIRST changes what it reads (TASK-268 added step 2b: the bounded root history index
// state/history/index.json, read when a session is active); a stale read set makes this sensor measure the wrong thing.
//
// Scope decisions:
// - The active ticket counts as its BRIEF (src/task-brief.js, <= 4,000 tokens; TASK-274), not the raw file. It counts toward the cap but is NOT part of the
//   growth simulation: one ticket's file does not grow with PROJECT size (500 tickets, thousands of
//   decisions). The "500 tickets" scenario therefore is not simulated; only the history held in
//   the session bundle is.
// - Growth is anchored to the bundle schema (state/bundle.schema.json): what the schema bounds is
//   simulated only up to its bound (BOUNDED_LISTS = maxItems 15: decisions, subagent_results,
//   loop_state.beta_findings, matched by full path; loop_state.note maxLength 4000 is never grown). A bounded list
//   or note already OVER its bound is a named problem (OVER BOUND), and the projection with every bounded list
//   filled to its bound is compared to the cap too (OVER CAP AT SCHEMA BOUND: a hard failure). EMPTY lists/objects are
//   NOT seeded (a fresh bundle written by lifecycle.js has them empty and must pass), and
//   handoff_summary / next_action are not history (a single overwritten field, not a list). Only
//   NON-EMPTY unbounded arrays (open_questions, blockers, unknown fields; `artifacts` is not grown: it is not a list the bundle accumulates) and id-keyed maps
//   (objects with >= 3 keys whose values are all objects) are grown to GROWN_ENTRIES.

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildBrief, readTaskText, BRIEF_MAX_TOKENS } from './task-brief.js';
import { HISTORY_BOUNDED_LISTS, INDEX_REL, validateIndex } from './history-store.js';
import { MAX_DECISIONS, MAX_SUBAGENT_RESULTS, MAX_BETA_FINDINGS, MAX_NOTE_LENGTH } from './bundle-compaction.js';

export const TOKEN_CAP = 20000;
export const CHARS_PER_TOKEN = 2.75; // measured: CLAUDE.md 83,807 chars = 30.5k tokens in /context (human decision 2026-12-10)
export const GROWTH_TOLERANCE = 0.05; // grown load may exceed baseline by 5% before it counts as growth
export const GROWN_ENTRIES = 3000;
// single source: the constants bundle-compaction.js keeps in lock-step with the schema; keyed by full path
export const BOUNDED_LISTS = { 'decisions': MAX_DECISIONS, 'subagent_results': MAX_SUBAGENT_RESULTS, 'loop_state.beta_findings': MAX_BETA_FINDINGS };

export const SKILL_REL = 'skills/orchestrator-routing/SKILL.md';
export const CLAUDE_REL = 'CLAUDE.md';

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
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
  if (!isPlain(pointer)) { problems.push('BAD SHAPE: state/session.json is not a JSON object'); return { sources, problems, idle }; }
  const id = pointer.active_session_id;
  if (typeof id === 'string' && (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) || id.includes('..'))) { problems.push('BAD SHAPE: state/session.json active_session_id is not a plain session id (path separators, "..", or odd characters)'); return { sources, problems, idle }; }
  if (id !== null && (typeof id !== 'string' || !id)) { problems.push('BAD SHAPE: state/session.json active_session_id must be a non-empty string or null'); return { sources, problems, idle }; }
  if (id === null) return { sources, problems, idle: true };
  const bundleRel = `state/sessions/${id}/session.json`;
  const bundleText = read(bundleRel);
  if (bundleText == null) { problems.push(`MISSING SOURCE: ${bundleRel} (named by the pointer's active_session_id)`); return { sources, problems, idle }; }
  sources.push({ source: bundleRel, text: bundleText });
  const historyText = read(INDEX_REL); // RESUME FIRST step 2b (optional: absent until the first record)
  if (historyText != null) {
    sources.push({ source: INDEX_REL, text: historyText });
    try { if (!isPlain(JSON.parse(historyText))) problems.push(`BAD SHAPE: ${INDEX_REL} is not a JSON object`); } catch { problems.push(`UNPARSEABLE JSON: ${INDEX_REL}`); }
  }
  let bundle;
  try { bundle = JSON.parse(bundleText); } catch { problems.push(`UNPARSEABLE JSON: ${bundleRel}`); return { sources, problems, idle }; }
  if (!isPlain(bundle)) { problems.push(`BAD SHAPE: ${bundleRel} is not a JSON object`); return { sources, problems, idle }; }
  const task = bundle.active_task;
  if (task !== null && task !== undefined && (typeof task !== 'string' || !task)) { problems.push(`BAD SHAPE: ${bundleRel} active_task must be a non-empty string or null`); return { sources, problems, idle }; }
  if (!task) return { sources, problems, idle };
  const taskRel = `tasks/${task}.json`;
  const taskText = read(taskRel);
  if (taskText == null) problems.push(`MISSING SOURCE: ${taskRel} (named by the bundle's active_task)`);
  else {
    // TASK-274: RESUME FIRST step 3 reads the bounded brief (node bin/init.js --task-brief <KEY>), not the whole file.
    let parsed = null;
    try { parsed = JSON.parse(taskText); } catch { problems.push(`UNPARSEABLE JSON: ${taskRel}`); }
    if (parsed !== null && !isPlain(parsed)) problems.push(`BAD SHAPE: ${taskRel} is not a JSON object`);
    const brief = buildBrief(readTaskText(read, task), task);
    sources.push({ source: `${taskRel} (brief)`, text: brief.text });
    if (!brief.ok) problems.push(`BRIEF FAILED: ${brief.text}`);
    else if (estimateTokens(brief.text.length) > BRIEF_MAX_TOKENS) problems.push(`OVER BRIEF CAP: the brief of ${task} is ${estimateTokens(brief.text.length)} tokens > ${BRIEF_MAX_TOKENS}`);
  }
  return { sources, problems, idle };
}

export function measure(read, { cap = TOKEN_CAP, pluginRead = null } = {}) {
  const c = collectSources(read, { pluginRead });
  const sources = c.sources.map(({ source, text }) => ({ source, chars: text.length, tokens: estimateTokens(text.length) }));
  const totalTokens = sources.reduce((n, s) => n + s.tokens, 0);
  return { sources, totalTokens, cap, problems: c.problems, idle: c.idle, ok: c.problems.length === 0 && totalTokens > 0 && totalTokens <= cap };
}


function growValue(v, n, path = '', bounds = BOUNDED_LISTS) {
  if (Array.isArray(v)) {
    if (!v.length) return v; // empty lists are not growth points (R-3)
    // schema-bounded lists are filled to their bound in BOTH baseline and grown runs, so reaching the bound is not growth
    const len = Math.max(Object.hasOwn(bounds, path) ? bounds[path] : n, v.length);
    return Array.from({ length: len }, (_, i) => growValue(structuredClone(v[i % v.length]), 0, '', bounds));
  }
  if (isPlain(v)) {
    const keys = Object.keys(v);
    const out = {};
    for (const k of keys) out[k] = growValue(v[k], n, path ? `${path}.${k}` : k, bounds);
    if (keys.length >= 3 && keys.every((k) => isPlain(v[k]))) {
      for (let i = 0; i < n; i++) out[`synthetic-${i}`] = structuredClone(v[keys[i % keys.length]]);
    }
    return out;
  }
  return v; // strings (incl. handoff_summary, next_action, note) and scalars are never grown
}

// n = 0 is the baseline: re-serialized with bounded lists at their schema bound, so measured growth is attributable to unbounded growth alone.
function growJson(text, n, bounds = BOUNDED_LISTS) {
  let obj;
  try { obj = JSON.parse(text); } catch { return text; }
  return JSON.stringify(growValue(obj, n, '', bounds), null, 2);
}

// Bounded lists / note already past their schema bound (the baseline pads up to the bound and would hide it).
export function boundProblems(bundleRel, text) {
  let b;
  try { b = JSON.parse(text); } catch { return []; }
  if (!isPlain(b)) return [];
  if (bundleRel === INDEX_REL) return validateIndex(b, bundleRel).filter((x) => /^(OVER BOUND|BAD ENTRY|BAD SHAPE)/.test(x));
  const out = [];
  for (const [path, max] of Object.entries(BOUNDED_LISTS)) {
    const v = path.split('.').reduce((o, k) => (isPlain(o) && Object.hasOwn(o, k) ? o[k] : undefined), b);
    if (Array.isArray(v) && v.length > max) out.push(`OVER BOUND: ${bundleRel} ${path} has ${v.length} entries > schema maxItems ${max}`);
  }
  const note = isPlain(b.loop_state) && Object.hasOwn(b.loop_state, 'note') ? b.loop_state.note : undefined;
  if (typeof note === 'string' && note.length > MAX_NOTE_LENGTH) out.push(`OVER BOUND: ${bundleRel} loop_state.note has ${note.length} chars > schema maxLength ${MAX_NOTE_LENGTH}`);
  return out;
}

// Reader over a synthetic grown project: only the session bundle (project history) is grown.
export function grownReader(read, entries = GROWN_ENTRIES) {
  return (rel) => {
    const t = read(rel);
    if (t != null && /^state\/sessions\/[^/]+\/session\.json$/.test(rel)) return growJson(t, entries);
    if (t != null && rel === INDEX_REL) return growJson(t, entries, HISTORY_BOUNDED_LISTS);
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
  if (m.totalTokens === 0) problems.push('ZERO TOKENS: nothing was measured, so the result proves nothing');
  if (m.totalTokens > m.cap) problems.push(`OVER CAP: ${m.totalTokens} tokens > ${m.cap}`);
  if (g.baseTokens > m.cap) problems.push(`OVER CAP AT SCHEMA BOUND: ${g.baseTokens} tokens projected with every bounded list filled to its schema maxItems > ${m.cap}`);
  for (const src of m.sources) if (src.source === INDEX_REL || /^state\/sessions\/[^/]+\/session\.json$/.test(src.source)) problems.push(...boundProblems(src.source, read(src.source) ?? ''));
  for (const x of g.growers) problems.push(`GROWS WITH PROJECT: ${x.source} ${x.before} -> ${x.after} tokens (+${x.delta}) when the session bundle / history index gains ${g.entries} history entries`);
  return { measure: m, growth: g, problems, ok: problems.length === 0 };
}

export function formatReport(r) {
  const lines = ['source'.padEnd(58) + 'chars'.padStart(9) + 'tokens'.padStart(9)];
  for (const s of r.measure.sources) lines.push(s.source.padEnd(58) + String(s.chars).padStart(9) + String(s.tokens).padStart(9));
  if (r.measure.idle) lines.push('idle: no active session (only fixed sources are loaded)');
  lines.push(`TOTAL (as stored on disk): ${r.measure.totalTokens} tokens vs cap ${r.measure.cap}`);
  lines.push(`GROWTH (baseline PADDED to the schema bound, not the current total; bundle then gains ${r.growth.entries} entries): ${r.growth.baseTokens} -> ${r.growth.grownTokens} tokens`);
  for (const p of r.problems) lines.push(p);
  lines.push(r.ok ? 'CONTEXT BUDGET: PASS' : 'CONTEXT BUDGET: FAIL');
  return lines.join('\n');
}
