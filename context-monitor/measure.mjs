/**
 * measure.mjs — context measurement + bundle checkpoint shared by the Stop and
 * PreCompact hooks (TASK-271). Every function is total: it returns a value or
 * null/false, it never throws.
 *
 * Why the Stop hook measures (and not the statusline): the Claude desktop app
 * never runs the statusline, but it does run the Stop hook, whose stdin carries
 * `transcript_path` and `context_window.context_window_size`.
 */

import {
  openSync, readSync, closeSync, fstatSync, writeFileSync, renameSync, unlinkSync, mkdirSync, readFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { readUsagePercent } from './usage.mjs';

const CHUNK = 256 * 1024;
const MAX_SCAN = 32 * 1024 * 1024;

/** Tokens in context on the last non-sidechain assistant line of the transcript, or null. */
export function readTranscriptTokens(transcriptPath) {
  let fd;
  try {
    if (typeof transcriptPath !== 'string' || !transcriptPath) return null;
    fd = openSync(transcriptPath, 'r');
    const size = fstatSync(fd).size;
    // Scan from the end, doubling the window until a usable line is found.
    for (let span = CHUNK; ; span *= 2) {
      const len = Math.min(span, size);
      const buf = Buffer.alloc(len);
      readSync(fd, buf, 0, len, size - len);
      const lines = buf.toString('utf8').split('\n');
      if (len < size) lines.shift(); // first line may be cut mid-way
      for (let i = lines.length - 1; i >= 0; i--) {
        const t = tokensOfLine(lines[i]);
        if (t !== null) return t;
      }
      if (len >= size || len >= MAX_SCAN) return null;
    }
  } catch {
    return null;
  } finally {
    if (fd !== undefined) try { closeSync(fd); } catch { /* ignore */ }
  }
}

function tokensOfLine(line) {
  if (!line || line.indexOf('"assistant"') === -1) return null;
  try {
    const o = JSON.parse(line);
    if (o?.type !== 'assistant' || o.isSidechain === true) return null;
    const u = o.message?.usage;
    if (!u || typeof u !== 'object') return null;
    const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    const total = n(u.input_tokens) + n(u.cache_read_input_tokens) + n(u.cache_creation_input_tokens);
    return total > 0 ? total : null;
  } catch {
    return null;
  }
}

/**
 * Context use of a hook input: a ready `context_window.used_percentage` wins;
 * otherwise transcript tokens / context_window_size. Returns
 * { percent, tokens, windowSize } or null when it cannot be measured.
 */
export function measureContext(data) {
  const ready = readUsagePercent(data);
  const size = data?.context_window?.context_window_size;
  const windowSize = typeof size === 'number' && size > 0 ? size : null;
  const tokens = readTranscriptTokens(data?.transcript_path);
  if (ready !== null) {
    return { percent: ready, tokens, windowSize };
  }
  if (tokens === null || windowSize === null) return null;
  return { percent: (tokens / windowSize) * 100, tokens, windowSize };
}

/** Active bundle dir under <cwd>/state, or null (no pointer, no bundle, unsafe id). */
export function activeBundleDir(cwd) {
  try {
    const root = cwd || process.cwd();
    const ptr = JSON.parse(readFileSync(join(root, 'state', 'session.json'), 'utf8'));
    const id = ptr?.active_session_id;
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) || id.includes('..')) return null;
    const dir = join(root, 'state', 'sessions', id);
    JSON.parse(readFileSync(join(dir, 'session.json'), 'utf8')); // bundle must exist and be readable
    return dir;
  } catch {
    return null;
  }
}

/**
 * Write context-checkpoint.json into the active bundle (tmp + rename). It is a
 * SEPARATE file on purpose: session.json is orchestrator-authored and schema
 * closed, so a hook never read-modify-writes it. Returns the path or null.
 */
export function writeCheckpoint(cwd, checkpoint) {
  const dir = activeBundleDir(cwd);
  if (!dir) return null;
  const target = join(dir, 'context-checkpoint.json');
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify({ at: new Date().toISOString(), ...checkpoint }, null, 2) + '\n', 'utf8');
    renameSync(tmp, target);
    return target;
  } catch {
    try { unlinkSync(tmp); } catch { /* ignore */ }
    return null;
  }
}

/** Claim a sentinel atomically (O_EXCL). True only for the single caller that created it. */
export function claim(dir, name) {
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), '1', { encoding: 'utf8', flag: 'wx' });
    return true;
  } catch {
    return false;
  }
}

export function release(dir, name) {
  try { unlinkSync(join(dir, name)); } catch { /* ignore */ }
}
