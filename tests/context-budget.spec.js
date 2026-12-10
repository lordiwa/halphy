import { describe, it, expect } from 'vitest';
import { runBudgetCheck, measure } from '../src/context-budget.js';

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
    const cases = [
      [{ 'state/sessions/S1/session.json': null }, /MISSING SOURCE: state\/sessions\/S1\/session\.json/],
      [{ 'state/session.json': '{nope' }, /UNPARSEABLE JSON: state\/session\.json/],
      [{ 'state/sessions/S1/session.json': '{nope' }, /UNPARSEABLE JSON: state\/sessions\/S1\/session\.json/],
      [{ 'tasks/TASK-1.json': null }, /MISSING SOURCE: tasks\/TASK-1\.json/],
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

  // Harm: a bundle whose size depends on project history (any JSON shape) grows every session and nobody is told which source did.
  it('fails naming the bundle when it grows via arrays, empty arrays, id maps, or prose strings (CU5)', () => {
    const o = { a: { v: 1 }, b: { v: 2 }, c: { v: 3 } };
    for (const grow of [{ decisions: [{ d: 'x' }] }, { open_questions: [] }, { by_id: o }, { handoff_summary: 'p'.repeat(1500) }, { nested: { list: [1] } }]) {
      const r = runBudgetCheck(withBundle(grow));
      expect(r.ok, JSON.stringify(Object.keys(grow))).toBe(false);
      expect(r.problems.join('\n')).toMatch(/GROWS WITH PROJECT: state\/sessions\/S1\/session\.json/);
    }
  });
});
