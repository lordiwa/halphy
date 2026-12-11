// tests/history-refs.spec.js (TASK-269 CU6) - check:history in the fast gate (reads the repo's own state/ by fs,
// same precedent as tests/graph-freshness.spec.js).
import { describe, it, expect } from 'vitest';

import { verifyHistory } from '../src/history-store.js';
import { REPO_ROOT } from './helpers/repoRoot.js';

describe('history references in the repo', () => {
  // Harm: a history detail is moved or deleted and the index line still points at it, so the orchestrator
  // answers "why was X decided?" from nothing (it must say "no encuentro el detalle", never invent it).
  it('CU6: every reference in the committed store (and in the local ignored one, when present) resolves', () => {
    const r = verifyHistory(REPO_ROOT);
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
  });
});
