#!/usr/bin/env node
/**
 * stop-hook.mjs — Stop hook (TASK-271 rewrite of the TASK-008 hook).
 *
 * It MEASURES context itself (measure.mjs: transcript tokens / window size, or
 * a ready used_percentage), so it works in the desktop app where the
 * statusline never runs. Cases:
 *   CU9  usage >= THRESHOLD: write a checkpoint into the active bundle and
 *        block ONCE per crossing, telling the model to update the handoff and
 *        tell the human "pausá con /clear, o compactá". Re-arms when usage
 *        drops below THRESHOLD.
 *   CU12 usage cannot be measured: say so ONCE per session (never silent).
 *
 * Loop safety: a Stop `block` makes the model continue, so (a) when
 * `stop_hook_active` is true the hook does nothing, and (b) each notice is
 * claimed with an exclusive-create sentinel BEFORE it is emitted. The claim is
 * atomic, so two copies of this hook (plugin hooks.json + a consumer
 * settings.json entry written by init) can never both notify.
 *
 * Sentinels: <cwd>/.claude/context-monitor/.instructed-<session>, .unmeasured-<session>.
 * Never throws.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { THRESHOLD, instructedFlagName } from './usage.mjs';
import { measureContext, writeCheckpoint, activeBundleDir, claim, release } from './measure.mjs';

function readStdin() {
  try { return JSON.parse(readFileSync(0, 'utf8')) ?? {}; } catch { return {}; }
}

function block(reason) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
}

try {
  const data = readStdin();
  const sessionId = data?.session_id || 'default';
  const cwd = data?.cwd || process.cwd();
  const dir = join(cwd, '.claude', 'context-monitor');
  const instructed = instructedFlagName(sessionId);
  const unmeasured = `.unmeasured-${sessionId}`;
  const m = measureContext(data);

  if (m === null) {
    if (data?.stop_hook_active !== true && claim(dir, unmeasured)) {
      block(
        'halphy no puede medir el uso de contexto en esta sesión (no hay datos de uso ni tamaño de ventana disponibles), ' +
        'así que NO está vigilando el umbral de ' + THRESHOLD + '%. Avisale al humano una sola vez, y que vigile el contexto por su cuenta.',
      );
    }
  } else {
    release(dir, unmeasured); // measurable again: a later outage may be reported once more
    if (m.percent < THRESHOLD) {
      release(dir, instructed); // re-arm for the next crossing
    } else if (data?.stop_hook_active !== true && claim(dir, instructed)) {
      const pct = Math.round(m.percent * 10) / 10;
      const saved = writeCheckpoint(cwd, {
        trigger: 'threshold', used_percent: pct, tokens: m.tokens, context_window_size: m.windowSize,
        session_id: sessionId, threshold: THRESHOLD,
      });
      const bundle = activeBundleDir(cwd);
      const where = saved
        ? `Checkpoint mecánico guardado en ${saved}. Ahora actualizá handoff_summary y next_action en ${join(bundle, 'session.json')} (sin tocar los demás campos).`
        : 'No hay sesión activa en state/ (sin bundle): el handoff NO se guardó mecánicamente; resumí el estado en tu respuesta.';
      block(`El contexto llegó al ${pct}% (umbral ${THRESHOLD}%). ${where} Luego decile al humano: "pausá con /clear, o compactá".`);
    }
  }
} catch { /* a hook must never break the turn */ }
process.exit(0);
