// tests/e2e/history-migration.spec.js (TASK-269, CU7-CU10) - real disk I/O on a fixture project.
import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';

import { makeTmpDir, cleanupAll } from '../helpers/tmpRepo.js';
import { REPO_ROOT } from '../helpers/repoRoot.js';
import { migrateHistory, compareHistory } from '../../src/history-migrate.js';
import { verifyHistory, MAX_DETAIL_CHARS } from '../../src/history-store.js';
import { collectSources, defaultReader } from '../../src/context-budget.js';

afterAll(() => cleanupAll());

const SID = '20260708T154259Z-29a27eda';
const SECRET = 'PRIVATE-SUBAGENT-OUTPUT';
const jl = (a) => a.map((x) => JSON.stringify(x)).join('\n') + '\n';

function fixture() {
  const root = makeTmpDir('hist-mig');
  const dir = join(root, 'state', 'sessions', SID);
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, 'skills', 'orchestrator-routing'), { recursive: true });
  writeFileSync(join(root, 'skills', 'orchestrator-routing', 'SKILL.md'), 'skill');
  writeFileSync(join(root, 'CLAUDE.md'), 'claude');
  writeFileSync(join(root, 'state', 'session.json'), JSON.stringify({ schema_version: 2, active_session_id: SID, updated_at: '2026-12-10T00:00:00.000Z' }));
  const big = 'x"\\y\n'.repeat(9000); // 45k chars of escape-heavy text: cannot fit one detail file
  const session = {
    schema_version: 2, session_id: SID, lifecycle_state: 'paused', updated_at: '2026-12-10T00:00:00.000Z', active_task: null, workflow_step: 'idle',
    next_action: 'n', handoff_summary: 'h', open_questions: [], blockers: [], pending_human_confirmation: null, mode: 'harness',
    decisions: [{ at: '2026-09-16T17:05:36.528Z', decision: 'use tmp+rename' }, { at: '2026-09-16T17:05:36.528Z', decision: 'use tmp+rename' }],
    subagent_results: [{ agent: 'reviewer', task: 'TASK-1', at: '2026-10-01T10:00:00.000Z', summary: big }],
  };
  writeFileSync(join(dir, 'session.json'), JSON.stringify(session, null, 2) + '\n');
  writeFileSync(join(dir, 'archive.jsonl'), jl([{ type: 'decision', archived_at: '2026-08-06T20:15:24.674Z', at: '2026-07-08T21:32:00.000Z', decision: 'old one' }]));
  writeFileSync(join(dir, 'lifecycle.log'), jl([{ at: '2026-07-08T15:42:59.794Z', op: 'start', from_step: null, to_step: 'idle' }]));
  writeFileSync(join(dir, 'subagent-log.jsonl'), jl([{ captured_at: '2026-12-10T16:22:36.809Z', agent_id: 'a1', last_assistant_message: `${SECRET} ${big}` }, { captured_at: '2026-12-10T16:29:26.061Z', agent_id: 'a2', last_assistant_message: 'short' }]));
  return { root, dir };
}
const tree = (root, sub) => {
  const out = {};
  const walk = (d) => { for (const n of existsSync(d) ? readdirSync(d) : []) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else out[relative(root, p).replace(/\\/g, '/')] = readFileSync(p, 'utf8'); } };
  walk(join(root, sub));
  return out;
};
const run = (root, ...args) => spawnSync(process.execPath, [join(REPO_ROOT, 'bin', 'init.js'), ...args], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8' });

describe('history migration (TASK-269)', () => {
  // Harm: the one-time migration drops or truncates a decision/subagent output, publishes git-ignored subagent output
  // into the committed store, or a second run duplicates every entry (history silently wrong, hard to notice).
  it('CU7-CU9: splits history into referenced pieces losslessly, keeps subagent output local, and a re-run changes nothing', () => {
    const { root, dir } = fixture();
    const backups = ['archive.jsonl', 'lifecycle.log', 'subagent-log.jsonl'].map((f) => [f, readFileSync(join(dir, f), 'utf8')]);
    const before = JSON.parse(readFileSync(join(dir, 'session.json'), 'utf8'));
    expect(collectSources(defaultReader(root)).problems).toEqual([]);

    expect(JSON.parse(run(root, '--migrate-history', '--dry-run').stdout)).toMatchObject({ dry_run: true, source_entries: 7, local_store: 2 });
    expect(existsSync(join(root, 'state', 'history'))).toBe(false); // dry-run writes nothing

    const r1 = run(root, '--migrate-history');
    expect(r1.status, r1.stderr).toBe(0);
    const after = JSON.parse(readFileSync(join(dir, 'session.json'), 'utf8'));
    expect(after.decisions).toEqual([]);
    expect(after.subagent_results).toEqual([]);
    expect({ ...after, decisions: before.decisions, subagent_results: before.subagent_results }).toEqual(before); // nothing else touched
    for (const [f, text] of backups) expect(readFileSync(join(dir, f), 'utf8')).toBe(text);
    expect(collectSources(defaultReader(root)).problems).toEqual([]); // RESUME FIRST reads the same way

    const cmp = compareHistory(root);
    expect(cmp.problems).toEqual([]);
    expect(cmp.counts.verified).toBe(7);
    const main = tree(root, 'state/history'); const local = tree(root, 'state/history-local');
    for (const body of Object.values(main)) expect(body).not.toContain(SECRET); // privacy: never in the committed store
    expect(Object.values(local).some((b) => b.includes(SECRET))).toBe(true);
    const parts = Object.entries(main).filter(([k]) => /-p\d+\.json$/.test(k));
    expect(parts.length).toBeGreaterThan(1); // the 45k entry was split, not cut
    for (const [, b] of [...parts, ...Object.entries(local)]) expect(b.length).toBeLessThanOrEqual(MAX_DETAIL_CHARS);
    rmSync(join(root, 'state', 'history-local'), { recursive: true }); // a fresh clone has no local area
    expect(verifyHistory(root).ok).toBe(true);
    expect(run(root, '--migrate-history').status).toBe(0); // rebuilds the local area from the kept subagent-log
    expect(tree(root, 'state/history-local')).toEqual(local);

    const snap = { main: tree(root, 'state/history'), sess: tree(root, 'state/sessions') };
    const r2 = run(root, '--migrate-history');
    expect(JSON.parse(r2.stdout)).toMatchObject({ to_write: 0, emptied: [] });
    expect({ main: tree(root, 'state/history'), sess: tree(root, 'state/sessions') }).toEqual(snap); // identical: no duplicates
  });

  // Harm: an interruption empties or half-writes the originals (history lost for good), or the re-run doubles
  // the pieces that the interrupted run already wrote.
  it('CU10: an interruption at any step leaves the originals intact and a re-run finishes with the same result as a clean run', async () => {
    const clean = fixture();
    await migrateHistory({ repoRoot: clean.root });
    const want = { main: tree(clean.root, 'state/history'), local: tree(clean.root, 'state/history-local') };
    for (const step of ['details:state/history', 'indexed:state/history', 'details:state/history-local', 'ledger', 'verified']) {
      const { root, dir } = fixture();
      const session = readFileSync(join(dir, 'session.json'), 'utf8');
      await expect(migrateHistory({ repoRoot: root, hook: (s) => { if (s === step) throw new Error(`boom at ${s}`); } })).rejects.toThrow(/boom/);
      expect(readFileSync(join(dir, 'session.json'), 'utf8')).toBe(session); // originals untouched until the very last step
      const rep = await migrateHistory({ repoRoot: root });
      expect(rep.emptied).toEqual([SID]);
      expect({ main: tree(root, 'state/history'), local: tree(root, 'state/history-local') }).toEqual(want);
      expect(compareHistory(root).ok).toBe(true);
    }
  });
});
