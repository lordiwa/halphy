import { describe, it, expect } from 'vitest';
import { routingBlockContent } from '../src/claude-md.js';
import { buildBrief, buildComment, BRIEF_MAX_CHARS } from '../src/task-brief.js';
import { runBudgetCheck, CHARS_PER_TOKEN } from '../src/context-budget.js';
import { CHARS_PER_TOKEN as BRIEF_CPT } from '../src/task-brief.js';

const mk = (comments, extra = {}) => JSON.stringify({ key: 'TASK-9', title: 'T', status: 'in_progress', verification_tier: 'tests-after', requires_uat: true, description: 'desc', acceptance_criteria: ['CU1: a', 'CU2: b'], comments, ...extra });
const big = Array.from({ length: 60 }, (_, i) => ({ author: 'orchestrator', at: 't', body: `line ${i + 1}\n${'x'.repeat(900)}` }));

describe('task brief (TASK-274)', () => {
  // Harm: a long ticket blows the startup cap, or an old comment / old open HIGH finding becomes unreachable or invisible.
  it('CU1/2/4/5: big ticket stays under the cap, lists every comment, shows an OLD open HIGH, marks cuts, opens comment N whole', () => {
    const cs = structuredClone(big);
    cs[2].body = '[FINDING-HIGH: old-one] the old unresolved problem\nmore';
    cs[3].body = '[FINDING-HIGH: done-one] x';
    cs[4].body = '[FINDING-RESOLVED: done-one]';
    const text = mk(cs, { description: 'd'.repeat(5000) });
    const b = buildBrief(text, 'TASK-9');
    expect(b.ok).toBe(true);
    expect(b.text.length).toBeLessThanOrEqual(BRIEF_MAX_CHARS);
    expect(b.text).toContain('ACCEPTANCE CRITERIA (2)');
    expect(b.text).toMatch(/OPEN \[FINDING-HIGH\][^\n]*: 1\n- old-one \(comment 3\)/i);
    expect(b.text).not.toMatch(/- done-one/i);
    for (const n of [1, 30, 60]) expect(b.text).toMatch(new RegExp(`^${n}\\. orchestrator: `, 'm'));
    expect(buildBrief(mk(cs, { description: 'd'.repeat(20000) }), 'TASK-9').text).toMatch(/\[SHORTENED: description is 20000 chars[^\]]*tasks\/TASK-9\.json/);
    expect(b.text).toContain('--task-comment TASK-9');
    const c = buildComment(text, 'TASK-9', 7);
    expect(c.ok).toBe(true);
    expect(c.text).toContain('x'.repeat(900));
    expect(buildComment(text, 'TASK-9', 61).ok).toBe(false);
  });

  // Harm: a ticket shape nobody tested pushes the brief past the cap (R-1), or a ticket that fits is shortened for no reason (R-2).
  it('CU3/4/6: cap holds for hostile shapes; a ticket that fits stays complete; missing or broken ticket is named, nothing invented', () => {
    const fin = Array.from({ length: 6 }, (_, i) => ({ author: 'r', body: `[FINDING-HIGH: f${i}] ${'y'.repeat(600)}` }));
    const shapes = [
      mk([...fin, ...big.slice(0, 37)], { description: 'd'.repeat(1800), acceptance_criteria: Array(7).fill('a'.repeat(590)) }),
      mk([], { acceptance_criteria: Array(400).fill('ac ' + 'a'.repeat(40)) }),
      mk(Array.from({ length: 2000 }, () => ({ author: 'o', body: 'x' }))),
      mk([], { title: 't'.repeat(50000) }),
      mk([{ author: 'a'.repeat(50000), body: 'x' }]),
    ];
    for (const s of shapes) expect(buildBrief(s, 'TASK-9').chars).toBeLessThanOrEqual(BRIEF_MAX_CHARS);
    const list = buildBrief(shapes[2], 'TASK-9').text;
    expect(list).toMatch(/OMITTED: comments 1\.\.\d+/);
    const desc = 'realistic description sentence. '.repeat(70);
    const acs = Array.from({ length: 4 }, (_, i) => `CU${i + 1}: ${'a long acceptance criterion with detail '.repeat(16)}`);
    const fits = buildBrief(mk([{ author: 'o', body: 'c1' }], { description: desc, acceptance_criteria: acs }), 'TASK-9');
    expect(desc.length).toBeGreaterThan(1800);
    expect(acs[0].length).toBeGreaterThan(600);
    expect(fits.text).toContain(desc);
    for (const a of acs) expect(fits.text).toContain(a);
    expect(fits.text).not.toMatch(/SHORTENED|OMITTED/);
    expect(BRIEF_CPT).toBe(CHARS_PER_TOKEN);

    // CU3: a small ticket shows every comment complete; CU6: missing / broken ticket is named, nothing invented
    const small = buildBrief(mk([{ author: 'a', body: 'first\nsecond line' }, { author: 'b', body: 'last' }]), 'TASK-9');
    expect(small.text).toContain('second line');
    expect(small.text).not.toContain('SHORTENED');
    for (const bad of [null, '{not json', '[1]']) {
      const m = buildBrief(bad, 'TASK-77');
      expect(m.ok).toBe(false);
      expect(m.text).toContain('TASK-77');
      expect(m.text).not.toMatch(/status:|TASK BRIEF TASK-77/);
    }
    // core (header + ACs + description) nearly fills the cap while comments exist: the mandatory list markers must still fit
    const twenty = Array.from({ length: 20 }, (_, i) => ({ author: 'orchestrator', at: 't', body: `comment ${i} first line\n${'x'.repeat(800)}` }));
    for (const d of [6088, 6093, 6098]) {
      const near = buildBrief(mk(twenty, { acceptance_criteria: Array.from({ length: 7 }, (_, i) => `CU${i + 1}: ${'a'.repeat(585)}`), description: 'd'.repeat(d) }), 'TASK-9');
      expect(near.chars).toBeLessThanOrEqual(BRIEF_MAX_CHARS);
    }

    // N-2: the full numbered list wins over inline bodies at ordinary sizes (no entry omitted), and N-1 / CLI layer
    const r1 = buildBrief(shapes[0], 'TASK-9').text;
    expect(r1).not.toMatch(/OMITTED: comments/);
    expect(r1).toMatch(/^43\. /m);
    const many = buildBrief(mk(Array.from({ length: 150 }, (_, i) => ({ author: 'o', body: `c${i}\n${'z'.repeat(300)}` })), { description: 'd'.repeat(1000) }), 'TASK-9').text;
    expect(many).not.toMatch(/OMITTED: comments/);
    expect(many).toMatch(/^1\. /m);
    expect(buildBrief(mk([], { marker: 'm1', confidence: { source_credibility: 0.9, corroboration: 0.5 } }), 'TASK-9').text).toMatch(/marker: m1 \| confidence: source_credibility=0\.9 corroboration=0\.5/);
    expect(buildBrief(mk([], { acceptance_criteria: 'oops' }), 'TASK-9').text).toMatch(/SHAPE PROBLEM: "acceptance_criteria"/);
    // N-3: ACs stay complete while the list is shortened; M-B: 100 open findings keep every id
    const fin100 = Array.from({ length: 100 }, (_, i) => ({ author: 'r', body: `[FINDING-HIGH: id${i}] ${'y'.repeat(300)}` }));
    const f100 = buildBrief(mk(fin100), 'TASK-9').text;
    for (let i = 0; i < 100; i++) expect(f100).toMatch(new RegExp(`id${i}\\b`, 'i'));
    const r1grown = buildBrief(mk([...fin, ...Array.from({ length: 300 }, (_, i) => ({ author: 'o', body: `c${i}\n${'z'.repeat(300)}` }))], { description: 'd'.repeat(1800), acceptance_criteria: Array(7).fill('a'.repeat(590)) }), 'TASK-9').text;
    expect(r1grown).not.toMatch(/ACCEPTANCE[\s\S]*SHORTENED[\s\S]*DESCRIPTION/);
    expect((r1grown.match(/a{590}/g) || []).length).toBe(7);
    const step3 = routingBlockContent().split('\n').filter((l) => /task-brief|task-comment|active_task/.test(l)).join('\n');
    expect(step3).toContain('dist/init.cjs');
    expect(step3).toContain('--task-brief <active_task>');
    expect(step3).not.toMatch(/read `tasks\/<active_task>\.json`/);
  });

  // Harm: the budget sensor keeps measuring the raw file, so startup stays over the cap although the brief is bounded.
  it('CU1: check:context-budget measures the brief, not the raw ticket file', () => {
    const files = { 'skills/orchestrator-routing/SKILL.md': 'a'.repeat(3000), 'CLAUDE.md': 'b'.repeat(3000), 'state/session.json': JSON.stringify({ active_session_id: 'S1' }), 'state/sessions/S1/session.json': JSON.stringify({ active_task: 'TASK-9' }), 'tasks/TASK-9.json': mk(big) };
    const r = runBudgetCheck((rel) => (rel in files ? files[rel] : null));
    const src = r.measure.sources.find((s) => s.source.startsWith('tasks/TASK-9.json'));
    expect(src.source).toContain('(brief)');
    expect(src.tokens).toBeLessThanOrEqual(4000);
    expect(r.measure.totalTokens).toBeLessThan(20000);
    expect(r.problems).toEqual([]);
    // a ticket the brief cannot build (bad key or file) must fail the sensor, never pass on the "not found" text
    const bad = runBudgetCheck((rel) => (rel === 'state/sessions/S1/session.json' ? JSON.stringify({ active_task: 'bad key' }) : rel === 'tasks/bad key.json' ? mk([]) : (rel in files ? files[rel] : null)));
    expect(bad.problems.join('\n')).toMatch(/BRIEF FAILED/);
  });
});
