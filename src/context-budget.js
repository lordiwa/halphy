// context-budget (TASK-267): measures what halphy loads at session start (orchestrator skill +
// CLAUDE.md + what RESUME FIRST reads) against a token cap, and checks that load does not grow
// with project size. Pure logic; the file reader is injectable. Tokens = ceil(chars / 3.5), no API.

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const TOKEN_CAP = 20000;
export const CHARS_PER_TOKEN = 3.5;
export const GROWTH_TOLERANCE = 0.05; // grown load may exceed real load by 5% before it counts as growth
export const GROWN_TICKETS = 500;
export const GROWN_ENTRIES = 3000;

export const FIXED_SOURCES = ['skills/orchestrator-routing/SKILL.md', 'CLAUDE.md'];

export const estimateTokens = (chars) => Math.ceil(chars / CHARS_PER_TOKEN);

export function defaultReader(repoRoot) {
  return (rel) => {
    const p = join(repoRoot, rel);
    return existsSync(p) ? readFileSync(p, 'utf8') : null;
  };
}

// Follows the 4-step RESUME FIRST contract: pointer -> bundle (if active_session_id) -> task (if active_task).
// Returns [{ source, text }] of everything loaded. Unparseable JSON is loaded as raw text (still costs context).
export function collectSources(read) {
  const out = [];
  for (const rel of FIXED_SOURCES) {
    const text = read(rel);
    if (text != null) out.push({ source: rel, text });
  }
  const pointerText = read('state/session.json');
  if (pointerText == null) return out;
  out.push({ source: 'state/session.json', text: pointerText });
  let pointer;
  try { pointer = JSON.parse(pointerText); } catch { return out; }
  const id = pointer && pointer.active_session_id;
  if (!id) return out;
  const bundleRel = `state/sessions/${id}/session.json`;
  const bundleText = read(bundleRel);
  if (bundleText == null) return out;
  out.push({ source: bundleRel, text: bundleText });
  let bundle;
  try { bundle = JSON.parse(bundleText); } catch { return out; }
  const task = bundle && bundle.active_task;
  if (!task) return out;
  const taskRel = `tasks/${task}.json`;
  const taskText = read(taskRel);
  if (taskText != null) out.push({ source: taskRel, text: taskText });
  return out;
}

export function measure(read, cap = TOKEN_CAP) {
  const sources = collectSources(read).map(({ source, text }) => ({
    source, chars: text.length, tokens: estimateTokens(text.length),
  }));
  const totalTokens = sources.reduce((n, s) => n + s.tokens, 0);
  return { sources, totalTokens, cap, ok: totalTokens <= cap };
}

// Grow every array field of a JSON document to `n` entries by cycling clones of its existing entries
// (empty arrays stay empty), as a long-lived project would accumulate them.
function growJson(text, n) {
  let obj;
  try { obj = JSON.parse(text); } catch { return text; }
  const grow = (v) => {
    if (Array.isArray(v)) {
      if (!v.length) return v;
      const base = v;
      const res = [];
      for (let i = 0; i < Math.max(n, v.length); i++) res.push(structuredClone(base[i % base.length]));
      return res;
    }
    return v;
  };
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const k of Object.keys(obj)) obj[k] = grow(obj[k]);
  }
  return JSON.stringify(obj, null, 2);
}

// Reader over a synthetic "grown" project: bundle/task array fields hold GROWN_ENTRIES entries,
// the tasks/ directory notionally holds GROWN_TICKETS tickets (the active task grows via its comments).
export function grownReader(read, entries = GROWN_ENTRIES) {
  return (rel) => {
    const t = read(rel);
    if (t == null) return t;
    if (/^state\/sessions\/[^/]+\/session\.json$/.test(rel) || /^tasks\/[^/]+\.json$/.test(rel)) return growJson(t, entries);
    return t;
  };
}

export function checkGrowth(read, { tolerance = GROWTH_TOLERANCE, entries = GROWN_ENTRIES } = {}) {
  const real = measure(grownReader(read, 0)); // same re-serialization as grown, so only growth differs
  const grown = measure(grownReader(read, entries));
  const realBy = new Map(real.sources.map((s) => [s.source, s.tokens]));
  const growers = grown.sources
    .map((s) => ({ source: s.source, before: realBy.get(s.source) ?? 0, after: s.tokens }))
    .filter((g) => g.after > g.before * (1 + tolerance))
    .map((g) => ({ ...g, delta: g.after - g.before }));
  return { realTokens: real.totalTokens, grownTokens: grown.totalTokens, growers, ok: growers.length === 0 };
}

export function runBudgetCheck(read, opts = {}) {
  const m = measure(read, opts.cap ?? TOKEN_CAP);
  const g = checkGrowth(read, opts);
  const problems = [];
  if (!m.ok) problems.push(`OVER CAP: ${m.totalTokens} tokens > ${m.cap}`);
  for (const x of g.growers) {
    problems.push(`GROWS WITH PROJECT: ${x.source} ${x.before} -> ${x.after} tokens (+${x.delta}) at ${GROWN_TICKETS} tickets / ${opts.entries ?? GROWN_ENTRIES} entries`);
  }
  return { measure: m, growth: g, problems, ok: problems.length === 0 };
}

export function formatReport(r) {
  const lines = ['source'.padEnd(58) + 'chars'.padStart(9) + 'tokens'.padStart(9)];
  for (const s of r.measure.sources) lines.push(s.source.padEnd(58) + String(s.chars).padStart(9) + String(s.tokens).padStart(9));
  lines.push(`TOTAL ${r.measure.totalTokens} tokens vs cap ${r.measure.cap}`);
  lines.push(`GROWTH (synthetic grown project): ${r.growth.realTokens} -> ${r.growth.grownTokens} tokens`);
  for (const p of r.problems) lines.push(p);
  lines.push(r.ok ? 'CONTEXT BUDGET: PASS' : 'CONTEXT BUDGET: FAIL');
  return lines.join('\n');
}
