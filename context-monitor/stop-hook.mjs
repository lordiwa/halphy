#!/usr/bin/env node
/**
 * stop-hook.mjs — Stop hook (TASK-271 rewrite of the TASK-008 hook).
 *
 * It MEASURES context itself (measure.mjs: transcript tokens / window size, or a ready
 * used_percentage), so it works in the desktop app where the statusline never runs. When the
 * statusline (CLI) also left a fresh reading (.pct-<id>) the HIGHER of the two decides; one alone
 * decides when the other is missing; then .flush-<id> (crossed), before declaring CU12. A .pct more than
 * 2 min older than the transcript is stale: with no own measurement it counts as absent (the .flush armed value if present, else CU12); with an
 * own reading below THRESHOLD and a stale .pct >= THRESHOLD the hook does nothing (no notice, no re-arm).
 * PreCompact deletes .pct/.flush (the context was emptied); .instructed stays and is released here once a later reading is below THRESHOLD.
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

import { readFileSync, existsSync, statSync } from 'node:fs';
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

// A .pct-<id> older than the transcript's last write by more than PCT_MAX_LAG_MS predates it (a leftover from
// before a /compact or /clear whose SessionStart cleanup did not run): ignored. The statusline rewrites it on
// every assistant message, so it normally trails the transcript by seconds; a longer lag (e.g. a >2 min tool call
// before the turn ends) can also hit a live reading, which is why a stale one only HOLDS (see readPct). No transcript: no check.
const PCT_MAX_LAG_MS = 120000;
// Returns { n, stale } or null. A stale reading is never used to pause; but it is not proof of "below threshold"
// either (a live .pct can lag after a >2 min tool call), so a stale >= THRESHOLD reading with own < THRESHOLD makes
// the hook neither notify nor re-arm. A stale .pct with NO own measurement (no window) falls to the .flush armed value if present, else CU12, as if absent.
function readPct(path, transcriptPath) {
  const n = readNumber(path);
  if (n === null) return null;
  try {
    if (typeof transcriptPath === 'string' && transcriptPath && statSync(transcriptPath).mtimeMs - statSync(path).mtimeMs > PCT_MAX_LAG_MS) return { n, stale: true };
  } catch { /* transcript unreadable: keep the reading */ }
  return { n, stale: false };
}

try {
  const data = readStdin();
  const sessionId = data?.session_id;
  const root = resolveRoot(data);
  const dir = sentinelDirFor(root);
  const instructed = instructedFlagName(sessionId);
  const unmeasured = unmeasuredFlagName(sessionId);

  // 1) own measurement and the statusline's .pct-<id>: the HIGHER wins (the statusline reads Claude Code's own
  // used_percentage, while the Stop input's context_window_size can exceed the real window: measured 19% vs the
  // statusline's 47%); one alone decides; 2) statusline arm flag; 3) nothing -> CU12.
  let m = measureContext(data);
  const pct = readPct(join(dir, pctFlagName(sessionId)), data?.transcript_path);
  let hold = false; // stale high .pct vs low own reading: undecidable -> neither notify nor re-arm
  if (pct !== null && !pct.stale && (m === null || pct.n > m.percent)) {
    // context_window_size null: the input's window is the one known to be wrong when the statusline outranks it
    m = { percent: pct.n, tokens: m?.tokens ?? null, windowSize: null, source: 'statusline' };
  } else if (pct !== null && pct.stale && pct.n >= THRESHOLD && m !== null && m.percent < THRESHOLD) {
    hold = true;
  }
  if (m === null) {
    const armed = readNumber(join(dir, armedFlagName(sessionId)));
    if (armed !== null) m = { percent: armed, tokens: null, windowSize: null, source: 'statusline' };
    else if (existsSync(join(dir, armedFlagName(sessionId)))) m = { percent: THRESHOLD, tokens: null, windowSize: null, source: 'statusline' };
  }

  if (m === null) {
    if (data?.stop_hook_active !== true && claim(dir, unmeasured) !== 'exists') {
      block(
        'halphy no puede medir el uso de contexto en esta sesión (no hay datos de uso ni tamaño de ventana disponibles), ' +
        'así que NO está vigilando el umbral de ' + THRESHOLD + '%. Avisale al humano una sola vez, y que vigile el contexto por su cuenta.',
      );
    }
  } else if (!hold) {
    release(dir, unmeasured); // measurable again: a later outage may be reported once more
    if (m.percent < THRESHOLD) {
      release(dir, instructed); // re-arm for the next crossing
    } else if (data?.stop_hook_active !== true && claim(dir, instructed) !== 'exists') {
      const pct = Math.round(m.percent * 10) / 10;
      const saved = writeCheckpoint(root, data, {
        trigger: 'threshold', used_percent: pct, tokens: m.tokens, context_window_size: m.windowSize, source: m.source ?? 'own',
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
