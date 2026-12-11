// tests/e2e/mcp-portable-package.spec.js
// TASK-264 CU10 — package.json "files" must ship everything the portable server reads at runtime
// (and little else). Runs `npm pack --dry-run` (no tarball written, nothing published).
import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';

import { REPO_ROOT } from '../helpers/repoRoot.js';

describe('TASK-264 portable package contents', () => {
  it('npm_pack_ships_what_halphy_mcp_reads_at_runtime_and_not_the_rest_of_the_repo (CU10)', () => {
    // Harm prevented: an npx-installed halphy-mcp missing a skill/agent/command/workflow/owned-skill file it reads
    // (broken tool at runtime), or the whole repo (18 MB of tests, docs, node_modules-free source) downloaded again.
    const out = execSync('npm pack --dry-run --json --ignore-scripts', { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const { files, unpackedSize } = JSON.parse(out)[0];
    const paths = files.map((f) => f.path);
    for (const needed of [
      'dist/halphy-mcp.cjs', '.claude-plugin/plugin.json',
      'skills/orchestrator-routing/SKILL.md', 'skills/orchestrator-routing/references/workflow.md', 'agents/developer.md', 'commands/init-project.md',
      'assimilated-skills/watch/SKILL.md', 'assimilated-skills/ui-ux-pro-max/SKILL.md',
    ]) expect(paths, needed).toContain(needed);
    expect(paths.some((p) => p.startsWith('workflows/'))).toBe(true);
    expect(paths.filter((p) => /^(tests|src|bin|docs|tasks|node_modules|state|design)\//.test(p))).toEqual([]);
    expect(paths).not.toContain('dist/mcp-server.cjs');
    expect(paths.some((p) => p.startsWith('context-monitor/'))).toBe(false); // init_project writes no hooks (CU11), nothing reads it
    expect(unpackedSize).toBeLessThan(8 * 1024 * 1024);
  });
});
