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
  openSync, readSync, closeSync, fstatSync, writeFileSync, renameSync, unlinkSync, mkdirSync, readFileSync, existsSync,
} from 'node:fs';
import { join, dirname, resolve, relative, isAbsolute } from 'node:path';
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

/**
 * Project root (M-3, TASK-271): CLAUDE_PROJECT_DIR when the hook's cwd is inside it; otherwise
 * walk up from cwd to the nearest dir holding state/session.json; otherwise cwd. So a session
 * that cd'd into a subdir still finds the bundle and shares one sentinel dir.
 */
export function resolveRoot(data) {
  const cwd = typeof data?.cwd === 'string' && data.cwd ? resolve(data.cwd) : process.cwd();
  const env = process.env.CLAUDE_PROJECT_DIR;
  if (typeof env === 'string' && env) {
    const rel = relative(resolve(env), cwd);
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) return resolve(env);
  }
  for (let d = cwd; ; d = dirname(d)) {
    if (existsSync(join(d, 'state', 'session.json'))) return d;
    if (dirname(d) === d) break;
  }
  return cwd;
}

export function sentinelDirFor(root) {
  return join(root, '.claude', 'context-monitor');
}

/** Active bundle { dir, session } under <root>/state, or null (no pointer, no bundle, unsafe id). */
export function activeBundle(root) {
  try {
    const ptr = JSON.parse(readFileSync(join(root, 'state', 'session.json'), 'utf8'));
    const id = ptr?.active_session_id;
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) || id.includes('..')) return null;
    const dir = join(root, 'state', 'sessions', id);
    const session = JSON.parse(readFileSync(join(dir, 'session.json'), 'utf8'));
    return { dir, session: session && typeof session === 'object' ? session : {} };
  } catch {
    return null;
  }
}

export function activeBundleDir(root) {
  return activeBundle(root)?.dir ?? null;
}

const MAX_MSG = 3000;

/** Text of the last non-sidechain assistant message in the transcript, or null. */
export function readLastAssistantText(transcriptPath) {
  let fd;
  try {
    if (typeof transcriptPath !== 'string' || !transcriptPath) return null;
    fd = openSync(transcriptPath, 'r');
    const size = fstatSync(fd).size;
    for (let span = CHUNK; ; span *= 2) {
      const len = Math.min(span, size);
      const buf = Buffer.alloc(len);
      readSync(fd, buf, 0, len, size - len);
      const lines = buf.toString('utf8').split('\n');
      if (len < size) lines.shift();
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i] || lines[i].indexOf('"assistant"') === -1) continue;
        try {
          const o = JSON.parse(lines[i]);
          if (o?.type !== 'assistant' || o.isSidechain === true) continue;
          const c = o.message?.content;
          const text = typeof c === 'string' ? c
            : Array.isArray(c) ? c.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n') : '';
          if (text.trim()) return text.slice(0, MAX_MSG);
        } catch { /* skip */ }
      }
      if (len >= size || len >= MAX_SCAN) return null;
    }
  } catch {
    return null;
  } finally {
    if (fd !== undefined) try { closeSync(fd); } catch { /* ignore */ }
  }
}

/**
 * Write context-checkpoint.json into the active bundle (tmp + rename) with REAL state
 * (R-1, TASK-271): the bundle's active_task / workflow_step / handoff_summary / next_action
 * copied as they are, the last main-thread assistant text, transcript_path, trigger and usage.
 * It is a SEPARATE file on purpose: session.json is orchestrator-authored and schema-closed,
 * so hooks never write it. Returns the path or null.
 */
export function writeCheckpoint(root, data, extra) {
  const b = activeBundle(root);
  if (!b) return null;
  const s = b.session;
  const lastMsg = typeof data?.last_assistant_message === 'string' && data.last_assistant_message.trim()
    ? data.last_assistant_message.slice(0, MAX_MSG)
    : readLastAssistantText(data?.transcript_path);
  const target = join(b.dir, 'context-checkpoint.json');
  const tmp = `${target}.${process.pid}.tmp`;
  try {
    const body = {
      at: new Date().toISOString(),
      ...extra,
      active_task: s.active_task ?? null,
      workflow_step: s.workflow_step ?? null,
      handoff_summary: s.handoff_summary ?? null,
      next_action: s.next_action ?? null,
      last_assistant_message: lastMsg,
      transcript_path: typeof data?.transcript_path === 'string' ? data.transcript_path : null,
    };
    writeFileSync(tmp, JSON.stringify(body, null, 2) + '\n', 'utf8');
    renameSync(tmp, target);
    return target;
  } catch {
    try { unlinkSync(tmp); } catch { /* ignore */ }
    return null;
  }
}

/**
 * Claim a sentinel atomically (O_EXCL). 'won' for the single caller that created it,
 * 'exists' when someone else already did, 'error' when the filesystem refused (the caller
 * should then notify anyway rather than go silent: L-2).
 */
export function claim(dir, name) {
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), '1', { encoding: 'utf8', flag: 'wx' });
    return 'won';
  } catch (e) {
    return e && e.code === 'EEXIST' ? 'exists' : 'error';
  }
}

export function release(dir, name) {
  try { unlinkSync(join(dir, name)); } catch { /* ignore */ }
}
