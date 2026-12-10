// tests/e2e/mcp-portable-packs.spec.js
// TASK-264 — portable pack_plan / pack_apply and the report_framework_bug local fallback, real disk I/O
// in temp dirs. gh is ALWAYS a stub: no real GitHub issue is ever created.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, existsSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createPortableServer, makeProjectResolver } from '../../src/mcp-portable.js';
import { REPO_ROOT } from '../helpers/repoRoot.js';

async function connect(dir, ghRunner) {
  const resolveProject = makeProjectResolver({ env: dir ? { HALPHY_PROJECT_DIR: dir } : {}, getRoots: async () => [] });
  const { server } = createPortableServer({ resolveProject, assetRoot: REPO_ROOT, ghRunner });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '0' }, { capabilities: {} });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return client;
}
const call = (c, name, args = {}) => c.callTool({ name, arguments: args });
const body = (r) => r.content[0].text;
function snapshot(root) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p); else out.push(`${relative(root, p)}:${readFileSync(p).length}`);
    }
  };
  walk(root);
  return out.sort();
}

const ANSWERS = {
  project_name: 'demo', project_description: 'd', project_type: 'cli-tool', target_users: 'devs',
  primary_use_cases: ['automation'], success_criteria: 'ok', problem_statement: 'p', goals: ['g'],
  scope_in: ['a'], scope_out: ['b'], cli_language: 'node', distribution_channel: 'npm', command_structure: 'flat',
  design_heavy: 'yes', estimated_screens: 8, stakes: 'real', design_ambition: 'branded', ui_framework: 'react',
  has_canvas_render: 'no', motion_required: 'no', needs_research: 'have-direction', assets_required: ['none'],
};

describe('TASK-264 portable packs + bug-report fallback (disk)', () => {
  it('pack_plan_is_read_only_pack_apply_installs_the_plan_inside_the_project_and_is_idempotent (CU1-CU4)', async () => {
    // Harm prevented: a "preview" that writes, an apply that differs from the plan or escapes the project, a re-run that changes things.
    const parent = mkdtempSync(join(tmpdir(), 'halphy-packs-'));
    const dir = join(parent, 'proj');
    mkdirSync(dir);
    const c = await connect(dir);
    // CU4: no PROJECT.md -> error naming init_project, nothing written.
    for (const tool of ['pack_plan', 'pack_apply']) {
      const r = await call(c, tool);
      expect(r.isError, tool).toBe(true);
      expect(body(r)).toMatch(/init_project/);
    }
    expect(snapshot(parent)).toEqual([]);

    expect((await call(c, 'init_project', { answers: ANSWERS })).isError).toBeFalsy();
    const initial = snapshot(parent);
    const plan = JSON.parse(body(await call(c, 'pack_plan'))).plan;
    expect(snapshot(parent)).toEqual(initial); // CU1: zero writes
    const planned = plan.install.map((o) => o.id).sort();
    expect(planned).toContain('skill:watch');
    expect(planned).toContain('skill:ui-ux-pro-max');

    const applied = JSON.parse(body(await call(c, 'pack_apply')));
    expect(applied.ok).toBe(true);
    expect(applied.plan.install.map((o) => o.id).sort()).toEqual(planned); // CU2: same as the plan
    expect(existsSync(join(dir, '.claude', 'skills', 'watch', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(dir, '.claude', 'skills', 'ui-ux-pro-max', 'SKILL.md'))).toBe(true);
    const after = snapshot(parent);
    expect(after.every((p) => !p.startsWith('..'))).toBe(true);
    expect(readdirSync(parent)).toEqual(['proj']); // nothing written outside the project

    const second = JSON.parse(body(await call(c, 'pack_apply')));
    expect(second.ok).toBe(true);
    expect(second.plan.install).toEqual([]); // CU3
    expect(snapshot(parent)).toEqual(after);
  });

  it('report_framework_bug_saves_inside_the_project_with_the_reason_when_gh_fails_and_never_outside_one (CU7)', async () => {
    // Harm prevented: a report lost silently (no path/reason), or written outside the project when none is resolved.
    const ghMissing = () => ({ status: 1, stdout: '', stderr: 'gh: command not found' });
    const fields = { title: 'T', observed: 'o', expected: 'e', steps: 's', environment: 'env', severity: 'low' };
    const confirmFlow = async (c) => {
      const pv = JSON.parse(body(await call(c, 'report_framework_bug', fields)));
      return call(c, 'report_framework_bug', { ...fields, confirm: true, preview_id: pv.preview_id });
    };
    const dir = mkdtempSync(join(tmpdir(), 'halphy-bug-'));
    const saved = JSON.parse(body(await confirmFlow(await connect(dir, ghMissing))));
    expect(saved.destination).toBe('local');
    expect(saved.reason).toBe('gh CLI not found');
    expect(saved.path.startsWith(join(dir, '.claude', 'framework-bug-reports'))).toBe(true);
    expect(readFileSync(saved.path, 'utf8')).toContain('# T');

    const cwdBefore = readdirSync(process.cwd()).sort();
    const noProject = await confirmFlow(await connect(null, ghMissing));
    expect(noProject.isError).toBe(true);
    expect(body(noProject)).toMatch(/nothing was written/i);
    expect(readdirSync(process.cwd()).sort()).toEqual(cwdBefore);
  });

  it('pack_apply_never_deletes_outside_the_project_for_traversal_ids_or_a_linked_skills_dir (TASK-264 R-1)', async () => {
    // Harm prevented: a crafted integrations.lock.json key ("skill:../../../x") or a junctioned .claude/skills
    // making pack_apply rm -rf a folder outside <project>/.claude/skills.
    const lockEntry = {
      kind: 'skill', origin: 'x', pin: '1', integrity: `sha256:${'0'.repeat(64)}`, scope: 'project', owners: [], required: 'soft',
      installed_at: '2026-01-01T00:00:00.000Z', install_method: 'assimilated', verified: 'unsigned',
    };
    const setup = async () => {
      const parent = mkdtempSync(join(tmpdir(), 'halphy-atk-'));
      const proj = join(parent, 'proj');
      mkdirSync(proj);
      const victim = join(parent, 'victim');
      mkdirSync(victim);
      writeFileSync(join(victim, 'precious.txt'), 'x');
      const c = await connect(proj);
      await call(c, 'init_project', { answers: ANSWERS });
      return { c, proj, victim, parent };
    };
    const writeLock = (proj, resources) => writeFileSync(join(proj, 'integrations.lock.json'), JSON.stringify({ schema_version: 1, resources }));

    const a = await setup(); // 1) traversal id
    writeLock(a.proj, { 'skill:../../../victim': lockEntry });
    const plan = JSON.parse(body(await call(a.c, 'pack_plan')));
    expect(plan.plan.remove).toEqual([]); // plan and apply agree: never a removal candidate...
    expect(plan.rejected.map((r) => r.id)).toEqual(['skill:../../../victim']); // ...but reported
    const applied = await call(a.c, 'pack_apply');
    expect(applied.isError).toBe(true);
    expect(JSON.parse(body(applied)).rejected).toHaveLength(1);
    expect(existsSync(join(a.victim, 'precious.txt'))).toBe(true);

    // N-9: Windows aliases ("watch." is "watch") and device names must be rejected too, never planned for removal
    const w = await setup();
    const aliasIds = ['skill:victim.', 'skill:watch.', 'skill:NUL', 'skill:con.txt', 'skill:COM1', 'skill:lpt9', 'skill:trail '];
    writeLock(w.proj, Object.fromEntries(aliasIds.map((id) => [id, lockEntry])));
    const wplan = JSON.parse(body(await call(w.c, 'pack_plan')));
    expect(wplan.plan.remove).toEqual([]);
    expect(wplan.rejected.map((r) => r.id).sort()).toEqual([...aliasIds].sort());

    const b = await setup(); // 2) .claude/skills junctioned outside; a perfectly safe id must not delete through it
    mkdirSync(join(b.proj, '.claude'), { recursive: true });
    mkdirSync(join(b.victim, 'stale'));
    writeFileSync(join(b.victim, 'stale', 'SKILL.md'), 'x');
    symlinkSync(b.victim, join(b.proj, '.claude', 'skills'), 'junction');
    writeLock(b.proj, { 'skill:stale': lockEntry });
    // N-6: pack_plan agrees with pack_apply: the escaping skills dir is flagged, not just refused at apply time
    const bplan = JSON.parse(body(await call(b.c, 'pack_plan')));
    expect(bplan.rejected.map((r) => r.id)).toContain('.claude/skills');
    const bapply = await call(b.c, 'pack_apply');
    expect(bapply.isError).toBe(true);
    expect(existsSync(join(b.victim, 'stale', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(b.victim, 'precious.txt'))).toBe(true);
  });
});
