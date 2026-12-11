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

    // compare must not report ok on a never-migrated project, nor once the ledger that proves the migration is gone
    expect(compareHistory(fixture().root).ok).toBe(false);
    const ledgerP = join(root, 'state', 'history', 'migration-ledger.json'); const ledgerText = readFileSync(ledgerP, 'utf8');
    rmSync(ledgerP);
    expect(compareHistory(root).problems.join('\n')).toMatch(/LEDGER MISSING/);
    writeFileSync(ledgerP, ledgerText);
    expect(compareHistory(root).ok).toBe(true);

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

    const sessionOf = (d) => readFileSync(join(d, 'session.json'), 'utf8');
    const detailsOf = (root) => Object.keys(tree(root, 'state/history')).filter((k) => /\/(decision|session|subagent_result)-[^/]+\.json$/.test(k));
    // M-1: a bundle array that shifts between an interrupted run and the re-run (compaction rotates the oldest out)
    // must not make the same id carry a different body (E_HISTORY_ID_CONFLICT on every later run).
    { const { root, dir } = fixture();
      const ses = JSON.parse(sessionOf(dir));
      const d = (n) => ({ at: `2026-09-1${n}T10:00:00.000Z`, decision: `d${n}` });
      ses.decisions = [d(1), d(2), d(3)];
      writeFileSync(join(dir, 'session.json'), JSON.stringify(ses, null, 2) + '\n');
      await expect(migrateHistory({ repoRoot: root, hook: (st) => { if (st === 'ledger') throw new Error('boom'); } })).rejects.toThrow(/boom/);
      ses.decisions = [d(2), d(3), d(4)]; // d1 rotated out into the archive, d4 pushed
      writeFileSync(join(dir, 'session.json'), JSON.stringify(ses, null, 2) + '\n');
      writeFileSync(join(dir, 'archive.jsonl'), readFileSync(join(dir, 'archive.jsonl'), 'utf8') + jl([{ type: 'decision', archived_at: '2026-09-20T00:00:00.000Z', ...d(1) }]));
      const rep = await migrateHistory({ repoRoot: root });
      expect(rep.emptied).toEqual([SID]);
      expect(JSON.parse(sessionOf(dir)).decisions).toEqual([]);
      expect(compareHistory(root).ok).toBe(true);
      const all = Object.values(tree(root, 'state/history')).join('\n');
      for (const n of [1, 2, 3, 4]) expect((all.match(new RegExp(`"decision": "d${n}"`, 'g')) ?? []).length).toBeGreaterThanOrEqual(1);
      expect(JSON.parse(JSON.stringify(await migrateHistory({ repoRoot: root })))).toMatchObject({ to_write: 0, emptied: [] }); // second run: nothing
    }
    // M-2a: verification failure after the ledger leaves session.json byte-identical (the pre-empty check is real)
    { const { root, dir } = fixture(); const before = sessionOf(dir);
      await expect(migrateHistory({ repoRoot: root, hook: (st) => { if (st === 'ledger') rmSync(join(root, detailsOf(root).find((k) => k.includes('/decision-')))); } })).rejects.toMatchObject({ code: 'E_MIGRATION_VERIFY' });
      expect(sessionOf(dir)).toBe(before);
    }
    // M-2b: an entry appended after verification is not in the store, so emptying keeps it
    { const { root, dir } = fixture();
      const rep = await migrateHistory({ repoRoot: root, hook: (st) => { if (st === 'verified') { const j = JSON.parse(sessionOf(dir)); j.decisions.push({ at: '2026-12-11T00:00:00.000Z', decision: 'late', rationale: 'r' }); writeFileSync(join(dir, 'session.json'), JSON.stringify(j, null, 2) + '\n'); } } });
      expect(rep.emptied).toEqual([SID]);
      expect(JSON.parse(sessionOf(dir)).decisions).toEqual([{ at: '2026-12-11T00:00:00.000Z', decision: 'late', rationale: 'r' }]);
    }
    // M-2c: an unparseable line in a source log is kept (as {raw}), not dropped; M-2d: check:history walks ledger refs
    { const { root, dir } = fixture();
      writeFileSync(join(dir, 'lifecycle.log'), readFileSync(join(dir, 'lifecycle.log'), 'utf8') + 'not json {{\n');
      await migrateHistory({ repoRoot: root });
      expect(Object.values(tree(root, 'state/history')).some((b) => b.includes('"raw": "not json {{"'))).toBe(true);
      expect(compareHistory(root).ok).toBe(true);
      const lp = join(root, 'state', 'history', 'migration-ledger.json'); const led = JSON.parse(readFileSync(lp, 'utf8'));
      led.entries.ghost = { src: 'x', sha256: 'x', refs: ['state/history/2026-01/ghost.json'] };
      writeFileSync(lp, JSON.stringify(led));
      expect(verifyHistory(root).problems.join('\n')).toMatch(/ghost\.json.*migration-ledger\.json entry ghost/);
    }
    // L-1: a schema-invalid bundle is reported by name and does not stop the others from being emptied
    { const { root, dir } = fixture();
      const bad = join(root, 'state', 'sessions', '20260101T000000Z-aaaaaaaa'); mkdirSync(bad, { recursive: true });
      writeFileSync(join(bad, 'session.json'), JSON.stringify({ ...JSON.parse(sessionOf(dir)), session_id: '20260101T000000Z-aaaaaaaa', lifecycle_state: 'bogus' }, null, 2) + '\n');
      const rep = await migrateHistory({ repoRoot: root });
      expect(rep.ok).toBe(false);
      expect(rep.failed.map((f) => f.session)).toEqual(['20260101T000000Z-aaaaaaaa']);
      expect(rep.emptied).toEqual([SID]);
      expect(JSON.parse(sessionOf(dir)).decisions).toEqual([]);
    }
  });
});
