import { describe, it, expect } from 'vitest';
import { runBudgetCheck, measure } from '../src/context-budget.js';

const fixture = (files) => (rel) => (rel in files ? files[rel] : null);
const small = (extra = {}) => fixture({
  'skills/orchestrator-routing/SKILL.md': 'a'.repeat(3500),
  'CLAUDE.md': 'b'.repeat(3500),
  'state/session.json': JSON.stringify({ active_session_id: 'S1' }),
  'state/sessions/S1/session.json': JSON.stringify({ active_task: 'TASK-1', handoff_summary: 'h', next_action: 'n' }),
  'tasks/TASK-1.json': JSON.stringify({ key: 'TASK-1', comments: [] }),
  ...extra,
});

describe('context budget sensor', () => {
  // Harm: a bounded, healthy project is flagged red, training everyone to ignore the sensor.
  it('passes on a small bounded project (CU1) and measures only fixed sources when idle (CU2)', () => {
    expect(runBudgetCheck(small()).ok).toBe(true);
    const idle = measure(fixture({ 'skills/orchestrator-routing/SKILL.md': 'a', 'CLAUDE.md': 'b' }));
    expect(idle.sources.map((s) => s.source)).toEqual(['skills/orchestrator-routing/SKILL.md', 'CLAUDE.md']);
  });

  // Harm: startup context silently exceeds 20k tokens and degrades session quality.
  it('fails when startup load is over the cap', () => {
    const r = runBudgetCheck(small({ 'CLAUDE.md': 'b'.repeat(80000) }));
    expect(r.ok).toBe(false);
    expect(r.problems.join('\n')).toMatch(/OVER CAP/);
  });

  // Harm: a bundle that is read whole grows with every decision and nobody is told which source did.
  it('fails naming the source that grows with project size (CU5)', () => {
    const r = runBudgetCheck(small({
      'state/sessions/S1/session.json': JSON.stringify({ active_task: null, decisions: [{ d: 'x'.repeat(100) }] }),
    }));
    expect(r.ok).toBe(false);
    expect(r.growth.growers.map((g) => g.source)).toContain('state/sessions/S1/session.json');
    expect(r.problems.join('\n')).toMatch(/GROWS WITH PROJECT: state\/sessions\/S1\/session\.json/);
  });
});
