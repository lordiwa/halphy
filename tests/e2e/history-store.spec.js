// tests/e2e/history-store.spec.js (TASK-268, CU4/CU5/CU6) - real disk I/O.
// Cases: CU4 one new file + one index line, crash-safe order; CU5 root index stays bounded under a
// project-sized load while every entry stays reachable; CU6 a moved/deleted reference is named.
import { describe, it, expect, afterAll, vi } from 'vitest';
import { readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { makeTmpDir, cleanupAll } from '../helpers/tmpRepo.js';
import { REPO_ROOT } from '../helpers/repoRoot.js';

// Lets one test make the root-index write fail, to prove the order detail -> index.
const boom = vi.hoisted(() => ({ re: null }));
vi.mock('../../src/atomic-write.js', async (orig) => {
  const real = await orig();
  return {
    ...real,
    atomicWriteFile: (target, bytes) => {
      if (boom.re && boom.re.test(String(target).replace(/\\/g, '/'))) throw new Error('simulated crash before the write');
      return real.atomicWriteFile(target, bytes);
    },
  };
});
// Lets one test force the next random ids, to prove the collision retry.
const rb = vi.hoisted(() => ({ queue: [] }));
vi.mock('node:crypto', async (orig) => {
  const real = await orig();
  return { ...real, randomBytes: (n) => (rb.queue.length ? Buffer.from(rb.queue.shift(), 'hex') : real.randomBytes(n)) };
});
const H = await import('../../src/history-store.js');

afterAll(() => cleanupAll());
const idx = (root) => JSON.parse(readFileSync(join(root, 'state', 'history', 'index.json'), 'utf8'));

describe('history store (disk)', () => {
  // Harm: a crash between the two writes leaves an index line pointing at a missing detail (a question about the
  // past would then be answered with an invented story), or recording a decision rewrites an old detail file.
  it('CU4: a record writes one new detail file plus one index line, detail first, and a crash never leaves a dangling line', async () => {
    const root = makeTmpDir('hist-rec');
    const a = await H.recordHistory({ repoRoot: root, kind: 'decision', line: 'use tmp+rename', detail: { decision: 'd', rationale: 'r' }, ticket: 'TASK-268', at: '2026-12-10T10:00:00.000Z' });
    const aFile = join(root, ...a.ref.split('/'));
    const aBytes = readFileSync(aFile, 'utf8');
    expect(JSON.parse(aBytes).detail.rationale).toBe('r');
    expect(idx(root).recent.map((e) => e.id)).toEqual([a.id]);

    const b = await H.recordHistory({ repoRoot: root, kind: 'subagent_result', line: 'developer done', detail: { summary: 's' }, at: '2026-12-10T11:00:00.000Z' });
    expect(idx(root).recent.map((e) => e.id)).toEqual([a.id, b.id]); // exactly one new line
    expect(readFileSync(aFile, 'utf8')).toBe(aBytes); // the earlier detail was not touched
    expect(H.verifyHistory(root).ok).toBe(true);

    for (const re of [/state\/history\/index\.json$/, /state\/history\/2026-12\/close-[^/]+\.json$/]) { // crash before the root write / before the detail write
      boom.re = re;
      await expect(H.recordHistory({ repoRoot: root, kind: 'close', line: 'closed', at: '2026-12-10T12:00:00.000Z' })).rejects.toThrow(/simulated crash/);
      boom.re = null;
      expect(idx(root).recent).toHaveLength(2); // the index never gained the line
      expect(H.verifyHistory(root).ok).toBe(true); // an orphan detail is allowed, a dangling line is not
    }
    await expect(H.recordHistory({ repoRoot: root, kind: 'nope', line: 'x' })).rejects.toThrow(/kind must be/);

    // the CLI is the write path the orchestrator uses
    const f = join(root, 'in.json');
    writeFileSync(f, JSON.stringify({ kind: 'close', line: 'via cli', ticket: 'TASK-268', detail: { sha: 'abc' } }));
    const run = (...args) => spawnSync(process.execPath, [join(REPO_ROOT, 'bin', 'init.js'), ...args], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8' });
    const rec = run('--record-history', f);
    expect(rec.status, rec.stderr).toBe(0);
    expect(JSON.parse(rec.stdout).ok).toBe(true);
    const chk = run('--check-history');
    expect(chk.status, chk.stderr).toBe(0);
    // input naming another repoRoot (or any unknown key) is refused and writes nothing anywhere
    const other = makeTmpDir('hist-other');
    for (const bad of [{ repoRoot: other }, { bogus: 1 }]) {
      writeFileSync(f, JSON.stringify({ kind: 'close', line: 'x', ...bad }));
      const r = run('--record-history', f);
      expect(r.status).not.toBe(0);
      expect(r.stdout + r.stderr).toMatch(/unknown field/);
      expect(existsSync(join(other, 'state', 'history'))).toBe(false);
    }
  });

  // Harm: startup context grows with the project (the root index swallows 500 tickets' history), or the roll-up
  // loses/duplicates entries so history silently disappears.
  it('CU5: under a project-sized load the root index stays within its bounds and every entry is still counted and reachable', async () => {
    const root = makeTmpDir('hist-roll');
    const TOTAL = 120;
    const kinds = ['decision', 'subagent_result', 'close', 'session'];
    for (let i = 0; i < TOTAL; i++) {
      const month = (i % 40); // 40 months, i.e. more than MAX_PERIODS
      const at = `${2023 + Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-${String(1 + (i % 27)).padStart(2, '0')}T0${i % 10}:00:00.000Z`;
      await H.recordHistory({ repoRoot: root, kind: kinds[i % 4], line: `entry ${i} ${'w'.repeat(300)}`, detail: { n: i }, at });
    }
    const root1 = idx(root);
    expect(H.validateIndex(root1)).toEqual([]);
    expect(root1.recent.length).toBe(H.MAX_RECENT);
    expect(root1.periods.length).toBeLessThanOrEqual(H.MAX_PERIODS);
    expect(readFileSync(join(root, 'state', 'history', 'index.json'), 'utf8').length).toBeLessThan(12000);
    const sum = (o) => Object.values(o).reduce((n, v) => n + v, 0);
    let counted = root1.recent.length + (root1.older ? sum(root1.older.counts) : 0);
    for (const p of root1.periods) counted += sum(JSON.parse(readFileSync(join(root, ...p.ref.split('/')), 'utf8')).counts);
    expect(counted).toBe(TOTAL);
    expect(H.verifyHistory(root).ok).toBe(true);
  });

  // Harm: a reference to a moved/deleted file goes unnoticed and the orchestrator invents the missing detail.
  it('CU6: the sensor names every reference whose file is missing or moved', async () => {
    const root = makeTmpDir('hist-miss');
    for (let i = 0; i < 20; i++) await H.recordHistory({ repoRoot: root, kind: 'decision', line: `d${i}`, at: `2026-0${1 + (i % 3)}-1${i % 9}T00:00:00.000Z` });
    const i0 = idx(root);
    expect(H.verifyHistory(root).ok).toBe(true);
    rmSync(join(root, ...i0.recent[0].ref.split('/')));
    rmSync(join(root, ...i0.periods[0].ref.split('/')));
    const r = H.verifyHistory(root);
    expect(r.ok).toBe(false);
    expect(r.problems.join('\n')).toContain(`MISSING DETAIL: ${i0.recent[0].ref}`);
    expect(r.problems.join('\n')).toContain(`MISSING DETAIL: ${i0.periods[0].ref}`);
    expect(existsSync(join(root, 'state', 'history'))).toBe(true);
    expect(readdirSync(join(root, 'state', 'history')).length).toBeGreaterThan(0);
  });
});

describe('history store review fixes (TASK-268)', () => {
  // Harm: two same-kind same-second records overwrite one "written once" detail (silent history loss, sensor green),
  // and deleting a folded month's detail+index passes the sensor.
  it('R: no id collision overwrites a detail; a deleted month index folded into older is reported', async () => {
    const root = makeTmpDir('hist-fix');
    const refs = new Set();
    for (let i = 0; i < 40; i++) refs.add((await H.recordHistory({ repoRoot: root, kind: 'decision', line: `d${i}`, at: '2026-12-10T10:00:00Z' })).ref);
    expect(refs.size).toBe(40);
    expect(readdirSync(join(root, 'state', 'history', '2026-12')).filter((f) => f !== 'index.json').length).toBe(40);
    // forced id collision: the second record must land under a NEW id and leave the first detail byte-identical
    const at = '2026-12-10T09:00:00Z';
    rb.queue.push('aaaaaaaa', 'aaaaaaaa');
    const c1 = await H.recordHistory({ repoRoot: root, kind: 'close', line: 'first', at });
    const c1Bytes = readFileSync(join(root, ...c1.ref.split('/')), 'utf8');
    rb.queue.push('aaaaaaaa', 'aaaaaaaa', 'bbbbbbbb');
    const c2 = await H.recordHistory({ repoRoot: root, kind: 'close', line: 'second', at });
    expect(c1.id.endsWith('aaaaaaaa')).toBe(true);
    expect(c2.id).not.toBe(c1.id);
    expect(c2.id.endsWith('bbbbbbbb')).toBe(true);
    expect(readFileSync(join(root, ...c1.ref.split('/')), 'utf8')).toBe(c1Bytes);
    expect(JSON.parse(readFileSync(join(root, ...c2.ref.split('/')), 'utf8')).line).toBe('second');
    // fold 2026-12 into older: fabricate an index whose periods are full, then roll
    for (let m = 1; m <= 26; m++) {
      const at = `2020-${String((m % 12) + 1).padStart(2, '0')}-01T00:00:00Z`;
      for (let k = 0; k < 16; k++) await H.recordHistory({ repoRoot: root, kind: 'close', line: `c${m}-${k}`, at: `${2000 + m}-01-01T00:00:${String(k).padStart(2, '0')}Z` });
    }
    expect(idx(root).older).toBeTruthy();
    expect(H.verifyHistory(root).ok).toBe(true);
    const from = idx(root).older.from;
    rmSync(join(root, 'state', 'history', from), { recursive: true, force: true });
    const v = H.verifyHistory(root);
    expect(v.ok).toBe(false);
    expect(v.problems.join('\n')).toMatch(/older/);
    // a line over 120 chars keeps its tail in the detail
    const long = 'x'.repeat(150) + 'TAIL';
    const r = await H.recordHistory({ repoRoot: root, kind: 'session', line: long, at: '2026-12-11T00:00:00Z' });
    expect(JSON.parse(readFileSync(join(root, ...r.ref.split('/')), 'utf8')).line.endsWith('TAIL')).toBe(true);
  }, 120000);
});
