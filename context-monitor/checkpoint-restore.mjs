#!/usr/bin/env node
/**
 * checkpoint-restore.mjs — SessionStart hook (TASK-271, R-1/R2-1): reads back the mechanical
 * checkpoint. It injects <bundle>/context-checkpoint.json as
 * hookSpecificOutput.additionalContext ONLY while the handoff was NOT refreshed since, judged by
 * CONTENT, independent of the model remembering to bump anything: the bundle's handoff_summary
 * and next_action still equal the copies in the checkpoint AND updated_at is not newer than the
 * checkpoint. Any change to either field, or a newer updated_at, counts as refreshed (a refresh
 * that leaves updated_at alone cannot make a stale copy overwrite the fresh handoff). Otherwise
 * (no bundle, no checkpoint, refreshed) it prints nothing. Read-only: never writes session.json.
 * Never throws.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { activeBundle, resolveRoot } from './measure.mjs';

try {
  let data = {};
  try { data = JSON.parse(readFileSync(0, 'utf8')) ?? {}; } catch { /* empty input */ }
  const b = activeBundle(resolveRoot(data));
  if (b) {
    const cp = JSON.parse(readFileSync(join(b.dir, 'context-checkpoint.json'), 'utf8'));
    const cpAt = Date.parse(cp?.at);
    const upAt = Date.parse(b.session.updated_at);
    const s = b.session;
    const unchanged = (s.handoff_summary ?? null) === cp.handoff_summary && (s.next_action ?? null) === cp.next_action;
    if (Number.isFinite(cpAt) && unchanged && !(Number.isFinite(upAt) && upAt >= cpAt)) {
      const ctx = [
        `halphy checkpointed the session state (${cp.trigger}, ${cp.at}) before this pause/compaction, and the bundle's handoff has not been refreshed since.`,
        'Refresh handoff_summary and next_action from it (atomic write recipe, state/README.md), then continue RESUME FIRST:',
        '',
        JSON.stringify(cp, null, 2),
      ].join('\n');
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: ctx } }));
    }
  }
} catch { /* nothing to restore */ }
process.exit(0);
