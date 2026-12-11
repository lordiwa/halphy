import { describe, it, expect } from 'vitest';
import { runBudgetCheck, measure } from '../src/context-budget.js';
import * as H from '../src/history-store.js';

const fixture = (files) => (rel) => (rel in files ? files[rel] : null);
const task = { key: 'TASK-1', acceptance_criteria: ['CU1: a', 'CU2: b', 'CU3: c'], comments: [{ author: 'o', body: 'one' }, { author: 'r', body: 'two' }] };
const bundle = { active_task: 'TASK-1', workflow_step: 'impl', handoff_summary: 'short handoff', next_action: 'n', history_index: 'history/INDEX.md', recent_decisions: 'see history/INDEX.md' };
const healthy = (extra = {}) => fixture({
  'skills/orchestrator-routing/SKILL.md': 'a'.repeat(3500),
  'CLAUDE.md': 'b'.repeat(3500),
  'state/session.json': JSON.stringify({ active_session_id: 'S1' }),
  'state/sessions/S1/session.json': JSON.stringify(bundle),
  'tasks/TASK-1.json': JSON.stringify(task),
  ...extra,
});
const withBundle = (b) => healthy({ 'state/sessions/S1/session.json': JSON.stringify({ ...bundle, ...b }) });

describe('context budget sensor', () => {
  // Harm: a bounded, healthy project is flagged red, or an idle session is mis-measured, training everyone to ignore the sensor.
  it('passes on a bounded active project (CU1) and on idle with missing pointer or null session (CU2)', () => {
    const r = runBudgetCheck(healthy());
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
    const fixed = { 'skills/orchestrator-routing/SKILL.md': 'a', 'CLAUDE.md': 'b' };
    for (const files of [fixed, { ...fixed, 'state/session.json': JSON.stringify({ active_session_id: null }) }]) {
      const idle = measure(fixture(files));
      expect(idle.ok).toBe(true);
      expect(idle.idle).toBe(true);
      expect(idle.sources.map((s) => s.source)).not.toContain('state/sessions/S1/session.json');
    }
  });

  // Harm: startup context exceeds 20k tokens, or a missing/unparseable source reads as "0 tokens, PASS" so a broken setup is trusted.
  it('fails on over cap and on every missing or unparseable source, naming each', () => {
    expect(runBudgetCheck(healthy({ 'CLAUDE.md': 'b'.repeat(80000) })).problems.join('\n')).toMatch(/OVER CAP/);
    const empty = runBudgetCheck(fixture({}));
    expect(empty.ok).toBe(false);
    expect(empty.problems.join('\n')).toMatch(/MISSING SOURCE: skills\/orchestrator-routing\/SKILL\.md/);
    expect(empty.problems.join('\n')).toMatch(/MISSING SOURCE: CLAUDE\.md/);
    expect(empty.problems.join('\n')).toMatch(/ZERO TOKENS/); // L-4: 0 tokens never passes
    expect(measure(fixture({ 'skills/orchestrator-routing/SKILL.md': '', 'CLAUDE.md': '' })).ok).toBe(false);
    const cases = [
      [{ 'state/sessions/S1/session.json': null }, /MISSING SOURCE: state\/sessions\/S1\/session\.json/],
      [{ 'state/session.json': '{nope' }, /UNPARSEABLE JSON: state\/session\.json/],
      [{ 'state/sessions/S1/session.json': '{nope' }, /UNPARSEABLE JSON: state\/sessions\/S1\/session\.json/],
      [{ 'tasks/TASK-1.json': null }, /MISSING SOURCE: tasks\/TASK-1\.json/],
      [{ 'tasks/TASK-1.json': '{nope' }, /UNPARSEABLE JSON: tasks\/TASK-1\.json/],
      [{ 'state/session.json': '[]' }, /BAD SHAPE: state\/session\.json/],
      [{ 'state/session.json': '{"active_session_id":5}' }, /BAD SHAPE: state\/session\.json active_session_id/],
      [{ 'state/sessions/S1/session.json': '"x"' }, /BAD SHAPE: state\/sessions\/S1\/session\.json is not/],
      [{ 'state/sessions/S1/session.json': '{"active_task":7}' }, /BAD SHAPE: .*active_task/],
    ];
    for (const [over, re] of cases) {
      const r = runBudgetCheck((rel) => (rel in over ? over[rel] : healthy()(rel)));
      expect(r.ok).toBe(false);
      expect(r.problems.join('\n')).toMatch(re);
    }
    // consumer project: skill only in the plugin dir resolves; absent in both is a problem
    const noSkill = healthy({ 'skills/orchestrator-routing/SKILL.md': null });
    expect(runBudgetCheck(noSkill, { pluginRead: fixture({ 'skills/orchestrator-routing/SKILL.md': 'a' }) }).problems).toEqual([]);
    expect(runBudgetCheck(noSkill).ok).toBe(false);
  });

  // Harm: a bundle whose size depends on project history grows every session and nobody is told which source did; or (R-3) the sensor fails the exact bundle halphy writes, so no result can ever be green.
  it('fails naming the bundle on unbounded growth, and passes the fresh lifecycle.js bundle and a schema-capped full one (CU5)', () => {
    const o = { a: { v: 1 }, b: { v: 2 }, c: { v: 3 } };
    for (const grow of [{ open_questions: ['q'] }, { blockers: ['b'] }, { by_id: o }, { nested: { list: [1] } }]) {
      const r = runBudgetCheck(withBundle(grow));
      expect(r.ok, JSON.stringify(Object.keys(grow))).toBe(false);
      expect(r.problems.join('\n')).toMatch(/GROWS WITH PROJECT: state\/sessions\/S1\/session\.json/);
    }
    const d = { at: '2026-01-01T00:00:00Z', decision: 'x', rationale: 'y' };
    const fresh = { schema_version: 2, session_id: 'S1', lifecycle_state: 'active', updated_at: 'x', active_task: 'TASK-1', workflow_step: 'impl', next_action: 'n'.repeat(1500), handoff_summary: 'h'.repeat(1500), open_questions: [], blockers: [], decisions: [], subagent_results: [], pending_human_confirmation: null };
    const capped = { ...fresh, decisions: Array(15).fill(d), subagent_results: Array(15).fill({ agent: 'developer', at: d.at, summary: 's' }), loop_state: { beta_findings: Array(15).fill('f'), note: 'n'.repeat(4000) } };
    for (const b of [fresh, capped]) expect(runBudgetCheck(withBundle(b)).problems).toEqual([]);
    expect(runBudgetCheck(withBundle({ ...fresh, decisions: [d] })).problems).toEqual([]); // 1 -> cap 15 is bounded, not growth
  });

  // Harm: a bundle small today whose bounded lists, filled to the schema bound, blow the cap passes green and later breaks startup context (R-4); an over-bound list hides behind the padding (M-7).
  it('fails hard at the schema bound and on over-bound lists; path-matched bounds; rejects a path-like session id and non-object task (R-4, M-7, M-9, L-8, L-9)', () => {
    const big = { at: 'x', decision: 'x'.repeat(4000), rationale: 'y' };
    const r = runBudgetCheck(withBundle({ decisions: [big] }));
    expect(r.ok).toBe(false);
    expect(r.problems.join('\n')).toMatch(/OVER CAP AT SCHEMA BOUND: \d+ tokens/);
    expect(r.problems.join('\n')).not.toMatch(/^OVER CAP:/m);
    const over = runBudgetCheck(withBundle({ decisions: Array(100).fill({ at: 'x', decision: 'x', rationale: 'y' }) }));
    expect(over.problems.join('\n')).toMatch(/OVER BOUND: .*decisions has 100/);
    expect(runBudgetCheck(withBundle({ loop_state: { decisions: ['a'] } })).problems.join('\n')).toMatch(/GROWS WITH PROJECT/);
    const bad = runBudgetCheck(healthy({ 'state/session.json': JSON.stringify({ active_session_id: '../../x' }) }));
    expect(bad.problems.join('\n')).toMatch(/BAD SHAPE: state\/session\.json active_session_id is not a plain/);
    expect(runBudgetCheck(healthy({ 'tasks/TASK-1.json': '[]' })).problems.join('\n')).toMatch(/BAD SHAPE: tasks\/TASK-1\.json/);
  });

  // Harm: history in the root index makes startup grow with the project (CU1/CU5) - a full-to-the-bound index must stay inside the budget, and an index that gains an unbounded field or breaks its bounds must be named.
  it('reads the bounded root history index at startup: bundle + index at the bound fit 6k tokens, and growth or broken bounds are named (CU1, CU5)', () => {
    const e = (i) => ({ id: `decision-20261210T231500Z-${String(i).padStart(4, '0')}`.padEnd(H.MAX_ID, 'x'), at: '2026-12-10T23:15:00.000Z', kind: 'decision', line: 'x'.repeat(H.MAX_LINE), ref: `state/history/2026-12/${'y'.repeat(H.MAX_REF - 22 - 5)}.json` });
    const per = (i) => ({ period: `2024-${String((i % 12) + 1).padStart(2, '0')}`, line: 'z'.repeat(H.MAX_PERIOD_LINE), ref: e(0).ref });
    const full = { schema_version: 1, recent: Array.from({ length: H.MAX_RECENT }, (_, i) => e(i)), periods: Array.from({ length: H.MAX_PERIODS }, (_, i) => per(i)), older: { from: '2020-01', to: '2023-12', counts: { decision: 99999, close: 99999, subagent_result: 99999, session: 99999 }, line: 'o'.repeat(H.MAX_PERIOD_LINE * 2) } };
    const atBound = { schema_version: 2, session_id: 'S1', lifecycle_state: 'active', updated_at: 'x', active_task: 'TASK-1', workflow_step: 'impl', next_action: 'n'.repeat(2000), handoff_summary: 'h'.repeat(2000), open_questions: [], blockers: [], decisions: [], subagent_results: [], pending_human_confirmation: null, mode: 'harness', loop_auth: {}, loop_state: {} };
    const files = (idx, extra = {}) => healthy({ 'skills/orchestrator-routing/SKILL.md': 'a'.repeat(14500), 'CLAUDE.md': 'b'.repeat(8000), 'state/sessions/S1/session.json': JSON.stringify(atBound, null, 2), 'state/history/index.json': H.serializeIndex(idx), ...extra });
    const ok = runBudgetCheck(files(full));
    expect(ok.problems).toEqual([]);
    const part = ok.measure.sources.filter((x) => /session\.json$|history\/index/.test(x.source) && x.source !== 'state/session.json').reduce((n, x) => n + x.tokens, 0);
    expect(part).toBeLessThanOrEqual(6000);
    expect(ok.measure.sources.map((x) => x.source)).toContain('state/history/index.json');
    const grows = runBudgetCheck(files(full, { 'state/history/index.json': JSON.stringify({ ...full, everything: [{ id: 'a' }] }) }));
    expect(grows.problems.join('\n')).toMatch(/GROWS WITH PROJECT: state\/history\/index\.json/);
    const over = runBudgetCheck(files({ ...full, recent: Array.from({ length: 40 }, (_, i) => e(i)) }));
    expect(over.problems.join('\n')).toMatch(/OVER BOUND: state\/history\/index\.json recent has 40/);
    const wide = runBudgetCheck(files({ ...full, recent: [{ ...e(1), line: 'x'.repeat(900) }] }));
    expect(wide.problems.join('\n')).toMatch(/BAD ENTRY: state\/history\/index\.json/);
    const extraKey = runBudgetCheck(files({ ...full, recent: [{ ...e(1), surprise: 'x'.repeat(50) }] }));
    expect(extraKey.problems.join('\n')).toMatch(/BAD ENTRY: state\/history\/index\.json/);
    const badOlder = runBudgetCheck(files({ ...full, older: { ...full.older, counts: { decision: 'many' } } }));
    expect(badOlder.problems.join('\n')).toMatch(/BAD ENTRY: state\/history\/index\.json older is malformed/);
    expect(runBudgetCheck(files(full, { 'state/history/index.json': '{nope' })).problems.join('\n')).toMatch(/UNPARSEABLE JSON: state\/history\/index\.json/);
  });
});
