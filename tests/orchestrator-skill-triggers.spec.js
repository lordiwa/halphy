// TASK-270 CU13/CU15/CU16/CU19 — the orchestrator-routing core SKILL.md stays small and every moved
// section/file stays reachable from its trigger table.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './helpers/repoRoot.js';
import { checkSkillTriggers } from './helpers/skillTriggerChecks.js';
import { collectSources } from '../src/context-budget.js';

const DIR = join(REPO_ROOT, 'skills', 'orchestrator-routing');
const core = readFileSync(join(DIR, 'SKILL.md'), 'utf8');
const refs = Object.fromEntries(readdirSync(join(DIR, 'references')).map((f) => [f, readFileSync(join(DIR, 'references', f), 'utf8')]));
const CORE = '| x | `references/a.md` | Alpha |\n';

describe('TASK-270 orchestrator-routing core + references', () => {
  // Harm: the always-loaded core silently regrows past the startup token budget.
  it('real skill: core is <= 16,500 chars', () => {
    expect(core.length).toBeLessThanOrEqual(16500);
  });

  // Harm: a reference stops being trigger-reachable (rules the orchestrator never reads when it needs them).
  it('real skill: no orphan or broken triggers', () => {
    expect(checkSkillTriggers(core, refs)).toEqual([]);
  });

  // Harm: references/ text leaks into the always-loaded startup budget (CU19), defeating the split.
  it('real skill: the budget sensor counts the core and never references/', () => {
    const PREFIX = 'skills/orchestrator-routing/';
    const read = (rel) => {
      if (rel === PREFIX + 'SKILL.md') return core;
      if (rel.startsWith(PREFIX + 'references/')) return refs[rel.slice((PREFIX + 'references/').length)] ?? null;
      return null;
    };
    expect(read(PREFIX + 'references/workflow.md')).toBeTruthy(); // reader really serves reference text
    expect(collectSources(read).sources.map((s) => s.source)).toEqual([PREFIX + 'SKILL.md']);
  });

  // Harm: a section moved out of the core with no trigger is never loaded, so its rule is lost in practice.
  it('fails naming an orphan file and an orphan section', () => {
    const p = checkSkillTriggers(CORE, { 'a.md': '## Alpha\n## Beta\n', 'b.md': '## Gamma\n' });
    expect(p).toContain('ORPHAN SECTION: "Beta" in references/a.md is not named by its trigger row');
    expect(p).toContain('ORPHAN FILE: references/b.md has no trigger row in SKILL.md');
  });

  // Harm: a trigger pointing at a missing file sends the orchestrator to read nothing at the moment it needs the rule.
  it('fails naming a trigger whose references/ file does not exist', () => {
    expect(checkSkillTriggers(CORE + '| y | `references/gone.md` | Z |\n', { 'a.md': '## Alpha\n' }))
      .toEqual(['BROKEN TRIGGER: SKILL.md names references/gone.md but that file does not exist']);
  });
});
