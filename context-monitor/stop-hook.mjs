#!/usr/bin/env node
/**
 * stop-hook.mjs — Stop hook (TASK-271 rewrite of the TASK-008 hook).
 *
 * It MEASURES context itself (measure.mjs: transcript tokens / window size, or a ready
 * used_percentage), so it works in the desktop app where the statusline never runs. When its
 * own input cannot be measured it falls back to the statusline's evidence (.pct-<id> = last
 * measured %, .flush-<id> = crossed) before declaring CU12.
 *   CU9  usage >= THRESHOLD: write a checkpoint with real state into the active bundle and block
 *        ONCE per crossing, telling the model to refresh the handoff and tell the human
 *        "pausá con /clear, o compactá". Re-arms when usage drops below THRESHOLD.
 *   CU12 no source has data: say so ONCE per session (never silent).
 *
 * Loop safety: a Stop `block` makes the model continue, so (a) when `stop_hook_active` is true
 * the hook does nothing, and (b) each notice is claimed with an exclusive-create sentinel BEFORE
 * it is emitted. The claim is atomic, so two copies of this hook (plugin hooks.json + a consumer
 * settings.json entry written by init) can never both notify. If the claim fails for a reason
 * other than "already claimed" (read-only dir) the notice is still emitted: never silent.
 *
 * Sentinels: <project root>/.claude/context-monitor/ (root: see measure.mjs#resolveRoot); the
 * session id is sanitized (usage.mjs#safeSessionId). Never throws.
 */

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { THRESHOLD, armedFlagName, instructedFlagName, unmeasuredFlagName, pctFlagName } from './usage.mjs';
import { measureContext, writeCheckpoint, activeBundle, claim, release, resolveRoot, sentinelDirFor } from './measure.mjs';

function readStdin() {
  try { return JSON.parse(readFileSync(0, 'utf8')) ?? {}; } catch { return {}; }
}

function block(reason) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
}

function readNumber(path) {
  try {
    const n = parseFloat(readFileSync(path, 'utf8'));
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
  } catch {
    return null;
  }
}

try {
  const data = readStdin();
  const sessionId = data?.session_id;
  const root = resolveRoot(data);
  const dir = sentinelDirFor(root);
  const instructed = instructedFlagName(sessionId);
  const unmeasured = unmeasuredFlagName(sessionId);

  // 1) own measurement; 2) statusline evidence; 3) nothing -> CU12.
  let m = measureContext(data);
  if (m === null) {
    const pct = readNumber(join(dir, pctFlagName(sessionId)));
    if (pct !== null) m = { percent: pct, tokens: null, windowSize: null };
    else {
      const armed = readNumber(join(dir, armedFlagName(sessionId)));
      if (armed !== null) m = { percent: armed, tokens: null, windowSize: null };
      else {
        if (existsSync(join(dir, armedFlagName(sessionId)))) m = { percent: THRESHOLD, tokens: null, windowSize: null };
      }
    }
  }

  if (m === null) {
    if (data?.stop_hook_active !== true && claim(dir, unmeasured) !== 'exists') {
      block(
        'halphy no puede medir el uso de contexto en esta sesión (no hay datos de uso ni tamaño de ventana disponibles), ' +
        'así que NO está vigilando el umbral de ' + THRESHOLD + '%. Avisale al humano una sola vez, y que vigile el contexto por su cuenta.',
      );
    }
  } else {
    release(dir, unmeasured); // measurable again: a later outage may be reported once more
    if (m.percent < THRESHOLD) {
      release(dir, instructed); // re-arm for the next crossing
    } else if (data?.stop_hook_active !== true && claim(dir, instructed) !== 'exists') {
      const pct = Math.round(m.percent * 10) / 10;
      const saved = writeCheckpoint(root, data, {
        trigger: 'threshold', used_percent: pct, tokens: m.tokens, context_window_size: m.windowSize,
        session_id: typeof sessionId === 'string' ? sessionId : null, threshold: THRESHOLD,
      });
      const bundle = activeBundle(root);
      const sessionFile = bundle ? join(bundle.dir, 'session.json') : null;
      const where = saved
        ? `Checkpoint mecánico (estado real) guardado en ${saved}; un hook de SessionStart lo reinyecta al reanudar.`
        : bundle
          ? 'El checkpoint mecánico NO se pudo escribir en el bundle.'
          : 'No hay sesión activa en state/ (sin bundle): el handoff NO se guardó mecánicamente.';
      const how = sessionFile
        ? ` Refrescá handoff_summary y next_action (máx. 2000 caracteres cada uno) en ${sessionFile} con la receta de escritura atómica de state/README.md (tmp en el mismo directorio + rename), sin tocar los demás campos salvo updated_at, que debe quedar en la hora actual (ISO); hoy ninguna CLI ni herramienta MCP hace "pause" (solo la librería src/lifecycle.js#pauseSession).`
        : ' Resumí el estado en tu respuesta.';
      block(`El contexto llegó al ${pct}% (umbral ${THRESHOLD}%). ${where}${how} Luego decile al humano: "pausá con /clear, o compactá".`);
    }
  }
} catch { /* a hook must never break the turn */ }
process.exit(0);
