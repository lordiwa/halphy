// TASK-272 CU1/CU3/CU4 — the always-loaded CLAUDE.md core stays small, never @-imports docs/rules/,
// and every rules file/section stays reachable from its trigger table.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './helpers/repoRoot.js';
import { checkSkillTriggers, checkNoRulesImports } from './helpers/skillTriggerChecks.js';

const OPTS = { dir: 'docs/rules', coreName: 'CLAUDE.md' };
const core = readFileSync(join(REPO_ROOT, 'CLAUDE.md'), 'utf8');
const rules = Object.fromEntries(readdirSync(join(REPO_ROOT, 'docs', 'rules')).map((f) => [f, readFileSync(join(REPO_ROOT, 'docs', 'rules', f), 'utf8')]));
const CORE = '| x | `docs/rules/a.md` | Alpha |\n';

describe('TASK-272 CLAUDE.md core + docs/rules', () => {
  // Harm: the always-loaded core regrows past 6k tokens (16,500 chars at chars/2.75) or @-imports a rules file, reloading everything at every chat start.
  it('real core: <= 16,500 chars and no @-import of a rules file', () => {
    expect(core.length).toBeLessThanOrEqual(16500);
    expect(checkNoRulesImports(core)).toEqual([]);
  });

  // Harm: a rules file/section loses its trigger (rule never read when needed) or a trigger points at nothing.
  it('real core: no orphan or broken triggers', () => {
    expect(Object.keys(rules).length).toBeGreaterThan(0);
    expect(checkSkillTriggers(core, rules, OPTS)).toEqual([]);
  });

  // Harm: the sensor itself goes blind, letting an import, orphan or broken trigger through.
  it('fails naming an import, an orphan file/section and a broken trigger', () => {
    expect(checkNoRulesImports('see @docs/rules/a.md\n')).toEqual(['IMPORT: CLAUDE.md @-imports docs/rules/a.md, which reloads the rules at every startup']);
    for (const imp of ['@H:/halphy/docs/rules/a.md', '@/h/halphy/docs/rules/a.md', '@docs\\rules\\a.md', '@docs/index.md']) {
      expect(checkNoRulesImports(`see ${imp}\n`), imp).toEqual([`IMPORT: CLAUDE.md @-imports ${imp.slice(1)}, which reloads the rules at every startup`]);
    }
    expect(checkNoRulesImports('plain docs/rules/a.md, user@example.com, `@docs/rules/a.md` span\n```\n@docs/rules/a.md\n```\n')).toEqual([]);
    const p = checkSkillTriggers(CORE + '| y | `docs/rules/gone.md` | Z |\n', { 'a.md': '## Alpha\n## Beta\n', 'b.md': '## Gamma\n' }, OPTS);
    expect(p).toContain('ORPHAN SECTION: "Beta" in docs/rules/a.md is not named by its trigger row');
    expect(p).toContain('ORPHAN FILE: docs/rules/b.md has no trigger row in CLAUDE.md');
    expect(p).toContain('BROKEN TRIGGER: CLAUDE.md names docs/rules/gone.md but that file does not exist');
  });
});
