#!/usr/bin/env node
// check-history (TASK-268 CU6): `npm run check:history`. Verifies every reference in
// state/history/index.json and its period indexes resolves to a file; exits 1 naming each broken one.
import { verifyHistory } from '../src/history-store.js';

const r = verifyHistory(process.env.CLAUDE_PROJECT_DIR || process.cwd());
console.log(r.empty ? 'HISTORY: no store yet (nothing recorded)' : `HISTORY: ${r.checked} references checked`);
for (const p of r.problems) console.log(p);
console.log(r.ok ? 'HISTORY CHECK: PASS' : 'HISTORY CHECK: FAIL');
process.exit(r.ok ? 0 : 1);
