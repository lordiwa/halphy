#!/usr/bin/env node
/**
 * checkpoint-restore.mjs — SessionStart hook (TASK-271, R-1): reads back the mechanical
 * checkpoint. When <bundle>/context-checkpoint.json is NEWER than the bundle's session.json
 * `updated_at` (i.e. the handoff was not refreshed since), it injects the checkpoint as
 * hookSpecificOutput.additionalContext with a note to refresh handoff_summary/next_action from
 * it. Otherwise (no bundle, no checkpoint, already refreshed) it prints nothing. Read-only:
 * never writes session.json. Never throws.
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
    if (Number.isFinite(cpAt) && !(Number.isFinite(upAt) && upAt >= cpAt)) {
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
