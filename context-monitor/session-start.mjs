#!/usr/bin/env node
/**
 * session-start.mjs — SessionStart hook for Claude Code.
 *
 * Matcher: clear|compact
 *
 * Fires after /clear or /compact. If HANDOFF.md exists at the project root,
 * emits the correct SessionStart envelope so Claude can restore in-flight work.
 * Safe no-op if HANDOFF.md is absent.
 *
 * Always clears all context-monitor sentinels (armed, instructed, unmeasured, pct) first so the
 * next crossing re-arms cleanly (AC2 idempotency). HANDOFF.md is a legacy store: since TASK-271
 * nothing writes it (the session bundle is the store, see checkpoint-restore.mjs); it is still
 * restored if a project has one.
 *
 * Sentinel directory (RELOCATION-SAFE):
 *   Sentinels are placed under <project root>/.claude/context-monitor/ (root: measure.mjs#resolveRoot —
 *   CLAUDE_PROJECT_DIR when it holds state/session.json, else the nearest ancestor of the stdin cwd that does, else cwd).
 *   This ensures sentinels are per-project, not next to this script.
 *
 * Hook input: JSON on stdin with { session_id, cwd, hook_event_name, ... }
 * Hook output (with HANDOFF.md):
 *   {
 *     "hookSpecificOutput": {
 *       "hookEventName": "SessionStart",
 *       "additionalContext": "<HANDOFF.md contents prefixed with restore notice>"
 *     }
 *   }
 * Hook output (no HANDOFF.md): exit 0 with no stdout (sentinels are still cleared).
 *
 * NOTE: The bare top-level { "additionalContext": "..." } shape is silently
 * ignored by Claude Code for SessionStart. The correct envelope is
 * hookSpecificOutput.hookEventName + hookSpecificOutput.additionalContext.
 *
 * Never throws on bad input.
 */

import { readFileSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { armedFlagName, instructedFlagName, unmeasuredFlagName, pctFlagName } from './usage.mjs';
import { resolveRoot, sentinelDirFor } from './measure.mjs';

function readStdin() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return {};
  }
}

const data = readStdin();
const sessionId = data?.session_id;

// Resolve project root: prefer cwd from hook input, fall back to process.cwd()
const projectRoot = resolveRoot(data);
const handoffPath = join(projectRoot, 'HANDOFF.md');

// Sentinel directory: always under the project root, never next to the script.
const sentinelDirectory = sentinelDirFor(projectRoot);

// Clear every context-monitor sentinel (armed, instructed, unmeasured, last pct) on /clear|/compact
// so the next crossing / CU12 notice re-arms cleanly — with or without a HANDOFF.md (TASK-271).
for (const name of [armedFlagName(sessionId), instructedFlagName(sessionId), unmeasuredFlagName(sessionId), pctFlagName(sessionId)]) {
  try { unlinkSync(join(sentinelDirectory, name)); } catch { /* ignore */ }
}

if (existsSync(handoffPath)) {
  let contents;
  try {
    contents = readFileSync(handoffPath, 'utf8');
  } catch {
    // Unreadable — silently exit
    process.exit(0);
  }

  // Emit the correct SessionStart envelope. A bare top-level additionalContext
  // is silently ignored by Claude Code; hookSpecificOutput is required.
  const response = {
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: [
        'A HANDOFF.md snapshot was found from the previous session. Restore context from it:',
        '',
        contents,
      ].join('\n'),
    },
  };

  process.stdout.write(JSON.stringify(response));
}

// No HANDOFF.md — exit 0 silently
process.exit(0);
