import { CV } from './lib.mjs';
import { readFileSync, readdirSync } from 'node:fs';
for (const f of readdirSync('H:/halphy/tasks').filter((x) => /^TASK-\d+\.json$/.test(x))) {
  const t = JSON.parse(readFileSync('H:/halphy/tasks/' + f, 'utf8'));
  if (t.status !== 'done') continue;
  const r = CV.auditCloseVerification(t, { repoRoot: 'H:/halphy' });
  if (r.status === 'verified') {
    const w = (t.comments || []).filter((c) => /^\s*\[WARGAMING\]/.test(c.body || ''));
    const last = w[w.length - 1];
    console.log(t.key, r.status, 'closedAt', t.comments.at(-1).at, '| lastWG:', last ? JSON.stringify(last.body.slice(0, 140)) : 'none');
  }
}
