/**
 * usage.mjs — Pure logic for context-window usage monitoring.
 *
 * This module contains ONLY pure, side-effect-free functions that can be unit
 * tested without any I/O. Flag-file writing, hook integration, and statusline
 * output are handled by the scripts that import this module.
 *
 * Exported interface:
 *   THRESHOLD          {number}  — Flush trigger at this usage percentage (35).
 *   readUsagePercent   {function} — Extract used_percentage from statusline JSON.
 *   shouldFlush        {function} — Pure decision: should a flush be triggered?
 *   armedFlagName      {function} — Returns the armed flag filename for a session.
 *   instructedFlagName {function} — Returns the instructed sentinel filename for a session.
 *   unmeasuredFlagName {function} — Returns the CU12 "cannot measure" sentinel filename.
 *   pctFlagName        {function} — Returns the statusline's last-percentage filename.
 *   safeSessionId      {function} — Session id reduced to a path-safe token.
 *
 * State machine (TASK-271): the STOP hook measures context itself (measure.mjs) and owns the
 * once-per-crossing sentinel (.instructed-<id>, exclusive-create) and the CU12 sentinel
 * (.unmeasured-<id>). The statusline (CLI only; the desktop app never runs it) is a second
 * evidence source: it writes .pct-<id> (last measured %) and .flush-<id> (armed = crossed). The Stop
 * hook uses the HIGHER of its own measurement and a fresh .pct-<id> (the Stop input's window size can
 * exceed the real one); .flush-<id> only when neither gives a number. Re-arm: the Stop hook (or the
 * statusline) removes .instructed-<id> when usage drops below THRESHOLD; pre-compact.mjs removes
 * .pct/.flush (not .instructed) before a compaction (session-start.mjs does so after /clear|/compact but is
 * not wired under the plugin).
 */

/**
 * The usage percentage at which a flush should be initiated.
 * This is the ONLY magic number for the flush threshold — all other scripts
 * must import this constant rather than hardcoding a value.
 * @type {number}
 */
export const THRESHOLD = 35;

/**
 * Extract the numeric used_percentage from a parsed statusline JSON object.
 *
 * @param {object|null|undefined} statuslineInput - Parsed statusline JSON.
 * @returns {number|null} The used_percentage, or null if unavailable/malformed.
 */
export function readUsagePercent(statuslineInput) {
  if (statuslineInput == null) return null;
  const cw = statuslineInput.context_window;
  if (cw == null) return null;
  const pct = cw.used_percentage;
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return null;
  return pct;
}

/**
 * Pure decision: should a flush be triggered right now?
 *
 * Returns true ONLY when:
 *   - percent is a number >= THRESHOLD, AND
 *   - alreadyFlagged is false/falsy  (idempotency: never re-fire while flagged)
 *
 * Returns false when percent is null (unknown usage = no flush).
 *
 * @param {number|null} percent      - Current usage percentage, or null.
 * @param {boolean}     alreadyFlagged - True if the flag file already exists.
 * @returns {boolean}
 */
export function shouldFlush(percent, alreadyFlagged) {
  if (percent === null || typeof percent !== 'number') return false;
  if (alreadyFlagged) return false;
  return percent >= THRESHOLD;
}

/** Session id reduced to [A-Za-z0-9._-] (no path separators), max 100 chars; 'default' when empty. */
export function safeSessionId(sessionId) {
  const s = String(sessionId ?? '').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100);
  return s || 'default';
}

/**
 * Returns the filename (not full path) for the per-session armed flag (set by the statusline
 * when it measures usage >= THRESHOLD; fallback evidence for the Stop hook). The session id is sanitized (M-2, TASK-271): an id like "/../../x" can never
 * make a sentinel path leave the sentinel directory.
 *
 * @param {string|null|undefined} sessionId
 * @returns {string}
 */
export function armedFlagName(sessionId) {
  return `.flush-${safeSessionId(sessionId)}`;
}

/** Filename of the per-session "one notice per crossing already given" sentinel. */
export function instructedFlagName(sessionId) {
  return `.instructed-${safeSessionId(sessionId)}`;
}

/** Filename of the per-session "cannot measure, already said so" sentinel (CU12, TASK-271). */
export function unmeasuredFlagName(sessionId) {
  return `.unmeasured-${safeSessionId(sessionId)}`;
}

/** Filename of the last percentage the statusline measured (the Stop hook takes the higher of it and its own reading, TASK-271). */
export function pctFlagName(sessionId) {
  return `.pct-${safeSessionId(sessionId)}`;
}
