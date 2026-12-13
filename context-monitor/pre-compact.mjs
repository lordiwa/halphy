#!/usr/bin/env node
/**
 * pre-compact.mjs — PreCompact hook (TASK-271, CU10).
 *
 * Writes the same mechanical checkpoint (real bundle state + last assistant message) as the
 * Stop hook into the active bundle before compaction (manual or auto); the SessionStart hook
 * checkpoint-restore.mjs reads it back afterwards. It never blocks the compaction and prints
 * nothing. Input: { session_id, transcript_path, cwd, trigger }. Never throws.
 */
import { readFileSync } from 'node:fs';
import { measureContext, writeCheckpoint, resolveRoot, release, sentinelDirFor } from './measure.mjs';
import { pctFlagName, armedFlagName } from './usage.mjs';

try {
  let data = {};
  try { data = JSON.parse(readFileSync(0, 'utf8')) ?? {}; } catch { /* empty input */ }
  const m = measureContext(data);
  const root = resolveRoot(data);
  // Compaction empties the context: the statusline's last % (.pct) and the armed flag describe the PRE-compaction window. Clearing them (session-start.mjs is not wired under the
  // plugin) stops a stale high .pct from pausing a fresh context. .instructed is KEPT: the Stop hook releases it when a
  // later reading is below the threshold (so a successful compaction re-arms), while a failed/partial compaction or a
  // statusline re-reporting the old % does not repeat the notice.
  for (const n of [pctFlagName(data.session_id), armedFlagName(data.session_id)]) release(sentinelDirFor(root), n);
  writeCheckpoint(root, data, {
    trigger: data.trigger === 'auto' ? 'precompact-auto' : 'precompact-manual',
    used_percent: m ? Math.round(m.percent * 10) / 10 : null,
    tokens: m ? m.tokens : null,
    context_window_size: m ? m.windowSize : null,
    session_id: typeof data.session_id === 'string' ? data.session_id : null,
  });
} catch { /* never break compaction */ }
process.exit(0);
