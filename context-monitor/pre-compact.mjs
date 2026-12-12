#!/usr/bin/env node
/**
 * pre-compact.mjs — PreCompact hook (TASK-271, CU10).
 *
 * Writes the same mechanical checkpoint as the Stop hook into the active bundle
 * before compaction (manual or auto), so state survives. It never blocks the
 * compaction and prints nothing. Input: { session_id, transcript_path, cwd, trigger }.
 * Never throws.
 */
import { readFileSync } from 'node:fs';
import { measureContext, writeCheckpoint } from './measure.mjs';

try {
  let data = {};
  try { data = JSON.parse(readFileSync(0, 'utf8')) ?? {}; } catch { /* empty input */ }
  const m = measureContext(data);
  writeCheckpoint(data.cwd || process.cwd(), {
    trigger: data.trigger === 'auto' ? 'precompact-auto' : 'precompact-manual',
    used_percent: m ? Math.round(m.percent * 10) / 10 : null,
    tokens: m ? m.tokens : null,
    context_window_size: m ? m.windowSize : null,
    session_id: data.session_id || 'default',
  });
} catch { /* never break compaction */ }
process.exit(0);
