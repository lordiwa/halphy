// tests/e2e/bundle-cap-inherit.spec.js (TASK-268 R-1) - real disk I/O.
import { describe, it, expect, afterAll } from 'vitest';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeTmpDir, cleanupAll } from '../helpers/tmpRepo.js';
import { writeBundleSession, bundleSessionPath, bundleDirFor } from '../../src/bundle.js';

afterAll(() => cleanupAll());
const base = (extra) => ({ schema_version: 2, session_id: '20260101T000000Z-aabbccdd', lifecycle_state: 'active', updated_at: '2026-01-01T00:00:00.000Z', workflow_step: 'idle', handoff_summary: 'ok', next_action: null, active_task: null, ...extra });

describe('bundle handoff cap (TASK-268 R-1)', () => {
  // Harm: a bundle valid before the cap (2,600-char handoff) makes every pause/loop/compaction write throw
  // E_BUNDLE_INVALID, bricking the session; while a NEW over-cap value must still be rejected (budget).
  it('inherited over-cap value passes, a changed or new over-cap value fails with the remedy', async () => {
    const root = makeTmpDir('bundle-cap');
    const long = 'h'.repeat(2600);
    mkdirSync(bundleDirFor(root, '20260101T000000Z-aabbccdd'), { recursive: true });
    const old = base({ handoff_summary: long });
    writeFileSync(bundleSessionPath(root, '20260101T000000Z-aabbccdd'), JSON.stringify(old));
    await writeBundleSession(root, '20260101T000000Z-aabbccdd', { ...old, workflow_step: 'impl' }); // lifecycle spread: unchanged
    expect(JSON.parse(readFileSync(bundleSessionPath(root, '20260101T000000Z-aabbccdd'), 'utf8')).workflow_step).toBe('impl');
    await expect(writeBundleSession(root, '20260101T000000Z-aabbccdd', { ...old, handoff_summary: long + 'y' })).rejects.toMatchObject({ code: 'E_BUNDLE_INVALID', message: expect.stringMatching(/history/) });
    await expect(writeBundleSession(makeTmpDir('bundle-cap2'), '20260101T000000Z-11223344', base({ next_action: 'n'.repeat(2001) }))).rejects.toMatchObject({ code: 'E_BUNDLE_INVALID' });
  });
});
