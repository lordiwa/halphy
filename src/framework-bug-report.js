// src/framework-bug-report.js
// TASK-010 — Framework bug reporter: secret scrubbing, context collection,
// GitHub issue creation, and local fallback.
//
// All public functions accept injectable dependencies (runner, readFile, exists,
// fallbackWriter) so the full suite runs with zero disk/network I/O in tests.

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { platform, release } from 'node:os';

// ---------------------------------------------------------------------------
// scrubSecrets
// ---------------------------------------------------------------------------

const REDACT_PREFIX = '[REDACTED';

/** Ordered list of {pattern, label} substitutions applied left-to-right. */
// A JWT is header.payload.signature: header has "eyJ" (not preceded by a letter/digit) followed by 8+ chars of
// [A-Za-z0-9_-], payload starts with "eyJ" + 8+ chars, signature 4+ chars. Splitting the run on "." and looking
// at three consecutive segments is linear in the run length, whatever the segment sizes.
function maskJwts(run) {
  if (!run.includes('.eyJ')) return run;
  const segs = run.split('.');
  const parts = [];
  for (let i = 0; i < segs.length;) {
    if (i + 2 < segs.length && segs[i + 1].length >= 11 && segs[i + 1].startsWith('eyJ') && segs[i + 2].length >= 4) {
      const h = segs[i];
      let p = h.indexOf('eyJ');
      while (p >= 0 && h.length - p >= 11 && p > 0 && /[A-Za-z0-9]/.test(h[p - 1])) p = h.indexOf('eyJ', p + 1);
      if (p >= 0 && h.length - p >= 11) {
        parts.push(h.slice(0, p) + REDACT_PREFIX + ':jwt]');
        i += 3;
        continue;
      }
    }
    parts.push(segs[i]);
    i += 1;
  }
  return parts.join('.');
}

// PEM private key blocks. A BEGIN with an END anywhere after it is masked through that END (no window: a 25 KB key is
// masked whole). A BEGIN with no END after it masks only the contiguous base64 lines directly after the header (up to
// 16 KB; text glued to the header counts as key material): lines separated by CRLF/LF or by a literal \n / \r\n (a key pasted into JSON), optional indentation, a blank line
// after the header and Proc-Type:/DEK-Info: lines of an encrypted key. A base64-looking WORD that continues into prose
// (`Traceback (most recent call last)`) is not a key line (it must end its line), so the prose that follows is never masked, and since no later BEGIN can have an END either, the END search is not repeated.
// The END is searched once per block and the scan resumes at it, so the pass is linear (a lazy [\s\S]*? regex was quadratic).
const PEM_ORPHAN_MAX = 16384;
function maskPemBlocks(text) {
  const head = /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g;
  const endRe = /-----END (?:[A-Z]+ )*PRIVATE KEY-----/g;
  const base64Lines = /(?:[A-Za-z0-9+/=]{8,})?(?:(?:(?:\r?\n|\\r\\n|\\n)[ \t]*)+(?:(?:Proc-Type|DEK-Info):[^\r\n\\]{0,80}|[A-Za-z0-9+/=]{8,}(?=[ \t]*(?:\r?\n|\\r\\n|\\n|$|["'}\]]))))*/y;
  let res = '';
  let pos = 0;
  let noEnd = false;
  for (let m = head.exec(text); m; m = head.exec(text)) {
    const bodyStart = m.index + m[0].length;
    let end;
    if (!noEnd) {
      endRe.lastIndex = bodyStart;
      const e = endRe.exec(text);
      if (e) end = e.index + e[0].length; else noEnd = true;
    }
    if (noEnd) {
      const chunk = text.slice(bodyStart, bodyStart + PEM_ORPHAN_MAX);
      base64Lines.lastIndex = 0;
      const b = base64Lines.exec(chunk);
      end = bodyStart + (b ? b[0].length : 0);
    }
    res += text.slice(pos, m.index) + REDACT_PREFIX + ':pem_private_key]';
    pos = end;
    head.lastIndex = end;
  }
  return pos === 0 && res === '' ? text : res + text.slice(pos);
}

// kv_secret is applied with a manual loop (not String#replace) so an exact OLDPWD can be skipped "as if the key had not
// matched": its value, if any, is then scanned again and a following key on the same text is still found.
function maskKv(text) {
  // head-only scan first: an exempt OLDPWD is skipped before its value is ever scanned, so the pass stays linear
  KV_HEAD_RE.lastIndex = 0;
  let res = '';
  let pos = 0;
  for (let h = KV_HEAD_RE.exec(text); h; h = KV_HEAD_RE.exec(text)) {
    const offset = h.index;
    if (h[0].startsWith('PWD') && text.slice(Math.max(0, offset - 3), offset) === 'OLD' && !/[A-Za-z0-9_]/.test(text[offset - 4] ?? '')) { KV_HEAD_RE.lastIndex = offset + 1; continue; }
    KV_STICKY_RE.lastIndex = offset;
    const m = KV_STICKY_RE.exec(text);
    if (!m) { KV_HEAD_RE.lastIndex = offset + 1; continue; }
    res += text.slice(pos, offset) + m[1] + REDACT_PREFIX + ':kv_secret]';
    pos = offset + m[0].length;
    KV_HEAD_RE.lastIndex = pos;
  }
  return pos === 0 && res === '' ? text : res + text.slice(pos);
}

const KV_RE = /((?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|secret[_-]?access[_-]?key|secret[_-]?key|client[_-]?secret|private[_-]?key)["'”’]?[^\S\r\n]*[=:][^\S\r\n]*(?:[=>:][^\S\r\n]*)?(?:\r?\n[^\S\r\n]*(?!["'“‘]?[^\s"'“”‘’]{0,80}(?:pwd|password|passwd|secret|token|key|credential|auth)["'”’]?[^\S\r\n]*[=:]))?)(?:(?:"(?:\\.|[^"\\\r\n]){4,256}"|'(?:\\.|[^'\\\r\n]){4,256}'|“[^”\r\n]{4,256}”|‘[^’\r\n]{4,256}’)|"(?!(?:\\.|[^"\\\r\n]){0,256}")[^\r\n]{4,256}|'(?!(?:\\.|[^'\\\r\n]){0,256}')[^\r\n]{4,256}|“(?![^”\r\n]{0,256}”)[^\r\n]{4,256}|‘(?![^’\r\n]{0,256}’)[^\r\n]{4,256}|(?:(?![,;&|/][^\S\r\n]{0,3}["']?(?:[A-Za-z_][\w.-]{0,64}["'”’]?[^\S\r\n]{0,3}[:=][^\S\r\n]{0,3}(?:[=>:][^\S\r\n]{0,3})?(?:\r?\n[^\S\r\n]{0,8})?["'“‘]|[\w.-]{0,64}?(?:pwd|password|passwd|secret|token|key|credential|auth)["'”’]?[^\S\r\n]{0,3}[:=][^\S\r\n]{0,3}(?:[^\s"'=]{4}|\r?\n)))[^\s"']){4,})/gi;

const KV_STICKY_RE = new RegExp(KV_RE.source, 'iy');
const KV_HEAD_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|secret[_-]?access[_-]?key|secret[_-]?key|client[_-]?secret|private[_-]?key)["'”’]?[^\S\r\n]*[=:]/gi;

const SECRET_PATTERNS = [
  // GitHub fine-grained PAT (longer prefix — must come before classic ghp_)
  // Loosened lower bound: `github_pat_` prefix alone is a strong signal; 20+ suffix chars
  { re: /github_pat_[A-Za-z0-9_]{20,}/g, label: 'github_pat' },
  // GitHub classic tokens
  { re: /ghp_[A-Za-z0-9]{20,}/g, label: 'ghp_token' },
  { re: /gho_[A-Za-z0-9]{20,}/g, label: 'gho_token' },
  { re: /ghs_[A-Za-z0-9]{20,}/g, label: 'ghs_token' },
  { re: /ghu_[A-Za-z0-9]{20,}/g, label: 'ghu_token' },
  { re: /ghr_[A-Za-z0-9]{20,}/g, label: 'ghr_token' },
  // TASK-264 R-6: npm, GitLab tokens and JWTs (header.payload.signature, both JSON parts start "eyJ")
  { re: /\bnpm_[A-Za-z0-9]{30,}/g, label: 'npm_token' },
  { re: /\bglpat-[A-Za-z0-9_-]{20,}/g, label: 'gitlab_token' },
  // JWTs are found per run of [A-Za-z0-9_.-] (one scan start per run, no length caps), see maskJwts.
  { re: /[A-Za-z0-9_.-]+/g, label: 'jwt', replace: (run) => maskJwts(run) },
  // Anthropic API keys (must come before generic sk-)
  { re: /sk-ant-[A-Za-z0-9\-_]{10,}/g, label: 'sk_ant_key' },
  // Modern OpenAI keys: sk-proj-..., sk-svcacct-..., sk-admin-..., and legacy sk-<chars>
  // Placed AFTER sk-ant- so Anthropic keys match their specific pattern first.
  // Allows hyphens and underscores in the body (segmented key format).
  // \b anchor prevents matching the "sk" tail of ordinary words like task-, risk-, disk-, ask-, desk-.
  { re: /\bsk-(?:proj|svcacct|admin)?-?[A-Za-z0-9_-]{20,}/g, label: 'sk_key' },
  // AWS access key IDs (AKIA* and ASIA*)
  { re: /(?:AKIA|ASIA)[A-Z0-9]{16}/g, label: 'aws_akid' },
  // Slack tokens: xoxb- (bot), xoxa- (app), xoxp- (user), xoxr- (refresh), xoxs- (socket)
  // \b anchor prevents matching if "xox" is a suffix of a longer word (e.g. myxoxb-...).
  { re: /\bxox[baprs]-[A-Za-z0-9_-]{10,}/g, label: 'slack_token' },
  // Google API keys (AIza prefix + 35 chars)
  { re: /AIza[0-9A-Za-z_-]{35}/g, label: 'google_api_key' },
  // PEM private key blocks — redact the entire block (non-greedy, bounded by END marker).
  // (?:[A-Z]+ )* matches the optional type word(s) (e.g. "RSA ", "ENCRYPTED ") before
  // "PRIVATE KEY", including the empty-string case (plain PKCS#8 "PRIVATE KEY").
  { label: 'pem_private_key', apply: maskPemBlocks },
  // URI-userinfo credentials: scheme://user:pass@host — e.g. a connection
  // string like bolt://neo4j:hunter2@db:7687. The username is `*` (not `+`)
  // because RFC 3986 userinfo allows an empty username, e.g. the common
  // redis://:password@host form. Only the credential portion (between
  // "://" and "@") is replaced; the captured scheme ($1) is kept so scheme
  // and host both stay legible for triage.
  {
    re: /(\w{1,64}:\/\/)[^/\s:@]*:[^/\s@]+@/gi,
    label: 'uri_userinfo',
    replace: (_match, scheme) => `${scheme}${REDACT_PREFIX}:uri_userinfo]@`,
  },
  // Bearer / Authorization header values — redact the token value that follows.
  // Matches: "Authorization: Bearer <token>", "Authorization: <token>",
  // or standalone "Bearer <token>" lines.
  { re: /(?:Authorization:[^\S\r\n]*(?:Bearer[^\S\r\n]*)?|Bearer[^\S\r\n]+)[A-Za-z0-9\-._~+/]+=*/gi, label: 'bearer_token' },
  // Env-var assignment patterns: FOO_TOKEN=value, BAR_SECRET="value",
  // FOO_AUTH=value, bare PASSWORD=value, etc.
  // The whole match is replaced unconditionally; no capture group is needed.
  {
    // TASK-264: a quoted value of up to 256 characters is masked whole (spaces, backslash-escaped quotes, curly
    // quotes) plus anything glued straight onto the closing quote (pg_password=“ab”cd”); a quote with no closing
    // quote within 256 characters masks the next <=256 characters, so a longer secret is masked at least that far.
    // PGPASSWORD-style names count. The NAME and the spaces around "=" are not length-capped (a cap would
    // un-mask what was masked before); the scan stays linear because only one \b start exists per word.
    re: /\b(?:\w*_(?:TOKEN|SECRET|KEY|PASSWORD|CREDENTIAL|AUTH)|\w*PASSWORD)\s*=[^\S\r\n]*(?:\r?\n[^\S\r\n]*(?!["'“‘]?[^\s"'“”‘’]{0,80}(?:pwd|password|passwd|secret|token|key|credential|auth)["'”’]?[^\S\r\n]*[=:]))?(?:(?:"(?:\\.|[^"\\\r\n]){1,256}"|'(?:\\.|[^'\\\r\n]){1,256}'|“[^”\r\n]{1,256}”|‘[^’\r\n]{1,256}’)|"(?!(?:\\.|[^"\\\r\n]){0,256}")[^\r\n]{1,256}|'(?!(?:\\.|[^'\\\r\n]){0,256}')[^\r\n]{1,256}|“(?![^”\r\n]{0,256}”)[^\r\n]{1,256}|‘(?![^’\r\n]{0,256}’)[^\r\n]{1,256}|["']?(?:(?![,;&|/][^\S\r\n]{0,3}["']?(?:[A-Za-z_][\w.-]{0,64}["'”’]?[^\S\r\n]{0,3}[:=][^\S\r\n]{0,3}(?:[=>:][^\S\r\n]{0,3})?(?:\r?\n[^\S\r\n]{0,8})?["'“‘]|[\w.-]{0,64}?(?:pwd|password|passwd|secret|token|key|credential|auth)["'”’]?[^\S\r\n]{0,3}[:=][^\S\r\n]{0,3}(?:[^\s"'=]{4}|\r?\n)))[^\s"'])+["']?)/gi,
    label: 'env_secret',
  },
  // TASK-264 R-6: "password: hunter2", "password=...", bare "token=...", "secret: ...", "api_key=...",
  // JSON ("password": "x") and AWS-style secret_access_key pairs. The key name must END at the keyword
  // (so "tokens=5", "token_count=1234", "max_tokens: 100" are left alone) and the value must be 4+
  // non-space characters. The key and separator stay legible; only the value is replaced.
  {
    // No prefix requirement (L-3/M-1): camelCase and compound keys (userPassword, authToken, apiKey) match, and
    // no name length can hide a secret. "tokens=5", "token_count=1234", "max_tokens: 100" still do not match
    // because the keyword must be followed directly by the separator.
    // Separator may be : = := => == ": =", followed by at most ONE line break + indentation (`password:\n  x`) unless the
    // next line itself starts a secret key. A value that opens with a quote is masked up to its closing quote, or - when
    // the line never closes it - for at most 256 characters. A bare value stops at , ; & | / only when the next key's
    // value opens with a quote or the next key is itself a secret keyword with a value (so base64 padding and slashes
    // inside a secret are kept); the last alternative is the bare class, so short curly values are masked too.
    // Only the shell variable OLDPWD (exact, upper case; checked on the head in maskKv) is exempt from the "pwd" key;
    // PWD=, dbPwd=, userPwd:, -Dpwd=, oldpwd= and the like ARE masked.
    // KNOWN LIMIT (accepted residual, TASK-264): malformed or mismatched quotes (`pg_password=“ab”cd”`,
    // `TOKEN=>"a b' and - privateKey:"S"`) can leave part of a value, or the next key's value, visible. A match
    // never consumes text after its closing quote, so one key can never swallow the following key.
    label: 'kv_secret',
    apply: maskKv,
  },
];

/**
 * Replace known secret patterns with [REDACTED:<label>].
 * Returns a scrubbed string. Never mutates the input.
 *
 * @param {string} text
 * @returns {string}
 */
export function scrubSecrets(text) {
  let out = text;
  for (const { re, label, replace, apply } of SECRET_PATTERNS) {
    if (apply) { out = apply(out); continue; } // a pattern that needs a linear scan the regex engine cannot give
    // Most patterns use non-capturing groups only, so the whole match is
    // replaced unconditionally and no prefix leaks into the output. A pattern
    // may supply its own `replace` function (e.g. to keep a captured scheme
    // legible) — see the uri_userinfo entry above.
    out = out.replace(re, replace ?? `${REDACT_PREFIX}:${label}]`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// collectContext
// ---------------------------------------------------------------------------

/**
 * Collect a safe, secret-free context block for a bug report.
 *
 * Accepts injectable readFile and exists helpers so tests run without real I/O.
 * NEVER reads .claude/settings.json or any path that contains "settings.json".
 *
 * @param {{ pluginRoot: string, projectDir: string, readFile?: function, exists?: function }} opts
 * @returns {string}  a markdown fenced block
 */
export function collectContext({
  pluginRoot,
  projectDir,
  readFile = (p) => readFileSync(p, 'utf8'),
  exists = (p) => existsSync(p),
}) {
  // Plugin version from <pluginRoot>/.claude-plugin/plugin.json
  let pluginVersion = 'unknown';
  try {
    const pluginJsonPath = join(pluginRoot, '.claude-plugin', 'plugin.json');
    if (exists(pluginJsonPath)) {
      const manifest = JSON.parse(readFile(pluginJsonPath));
      pluginVersion = manifest.version ?? 'unknown';
    }
  } catch {
    // degraded — leave pluginVersion as 'unknown'
  }

  // Project name from PROJECT.md frontmatter
  let projectName = 'unknown';
  try {
    const projectMdPath = join(projectDir, 'PROJECT.md');
    if (exists(projectMdPath)) {
      const raw = readFile(projectMdPath);
      // init writes the frontmatter key as `name:` (older/tests: `project_name:`).
      const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      const m = fm && fm[1].match(/^(?:project_name|name):[ \t]*(.+?)[ \t]*$/m);
      if (m) projectName = m[1].replace(/^["']|["']$/g, '');
    }
  } catch {
    // degraded
  }

  // Active session / task from state/session.json (key only — never body)
  let activeSession = 'none';
  let activeTask = 'none';
  try {
    const sessionPtrPath = join(projectDir, 'state', 'session.json');
    if (exists(sessionPtrPath)) {
      const ptr = JSON.parse(readFile(sessionPtrPath));
      if (ptr.active_session_id) {
        activeSession = ptr.active_session_id;
        const bundlePath = join(
          projectDir,
          'state',
          'sessions',
          ptr.active_session_id,
          'session.json',
        );
        if (exists(bundlePath)) {
          const bundle = JSON.parse(readFile(bundlePath));
          activeTask = bundle.active_task ?? 'none';
        }
      }
    }
  } catch {
    // degraded
  }

  return [
    '```',
    `plugin_version: ${pluginVersion}`,
    `os: ${platform()} ${release()}`,
    `project: ${projectName}`,
    `active_session: ${activeSession}`,
    `active_task: ${activeTask}`,
    '```',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// buildIssueBody
// ---------------------------------------------------------------------------

/**
 * Compose and scrub the complete issue body.
 *
 * Field names match the ticket ACs: observed / expected / steps / environment
 * (NOT the skill's repro/actual names).
 *
 * @param {{ title: string, observed: string, expected: string, steps: string,
 *            environment: string, severity: string, evidence?: string,
 *            context: string }} opts
 * @returns {string}  secret-scrubbed markdown body
 */
export function buildIssueBody({
  title,
  observed,
  expected,
  steps,
  environment,
  severity,
  evidence,
  context,
}) {
  const parts = [
    `## What happened\n${observed}`,
    `## What was expected\n${expected}`,
    `## Steps to reproduce\n${steps}`,
    `## Environment\n${environment}`,
    `## Severity\n${severity}`,
  ];
  if (evidence) {
    parts.push(`## Evidence\n\`\`\`\n${evidence}\n\`\`\``);
  }
  parts.push(`## Auto-collected context\n${context}`);

  const raw = parts.join('\n\n');
  return scrubSecrets(raw);
}

// ---------------------------------------------------------------------------
// detectGh
// ---------------------------------------------------------------------------

function defaultRunner(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', timeout: 8_000, ...opts });
}

// TASK-264 N-8: spawnSync-shaped result ({status,stdout,stderr,error,signal}) from an ASYNC spawn, so a
// long-running `gh issue create` does not block the (single-threaded) stdio MCP server.
export function asyncRunner(cmd, args, { input, timeout } = {}) {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let timedOut = false;
    let settled = false;
    const done = (r) => { if (!settled) { settled = true; clearTimeout(timer); resolve(r); } };
    let child;
    try {
      child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (error) {
      resolve({ status: null, stdout: '', stderr: '', error });
      return;
    }
    const timer = timeout ? setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch { /* already gone */ }
      const error = Object.assign(new Error(`spawn ${cmd} ETIMEDOUT`), { code: 'ETIMEDOUT' });
      done({ status: null, stdout: out, stderr: err, error, signal: 'SIGTERM' });
    }, timeout) : null;
    child.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { err += d; });
    child.on('error', (error) => done({ status: null, stdout: out, stderr: err, error }));
    child.on('close', (status, signal) => { if (!timedOut) done({ status, stdout: out, stderr: err, signal }); });
    child.stdin.on('error', () => { /* gh exited before reading the body: the close handler reports it */ });
    child.stdin.end(input ?? '');
  });
}

// `gh issue create` talks to GitHub: far more than the 8 s a local `gh --version` needs.
export const GH_CREATE_TIMEOUT_MS = 60_000;

/**
 * Detect whether the gh CLI is available and authenticated.
 *
 * Handles the gh <= 2.42.1 exit-code bug: `gh auth status` exits 0 even when
 * not authenticated — so we also check stderr for the "not logged into" string.
 *
 * @param {function} [runner]  injectable: (cmd, args) => {status, stdout, stderr}
 * @returns {{ available: boolean, authenticated: boolean }}
 */
export function detectGh(runner = defaultRunner) {
  const ver = runner('gh', ['--version']);
  if (ver.status !== 0) return notAvailable(ver);
  return interpretAuth(runner('gh', ['auth', 'status']));
}

/** Same as detectGh but awaits the runner (a sync stub still works); the default spawns asynchronously. */
export async function detectGhAsync(runner = (cmd, args) => asyncRunner(cmd, args, { timeout: 8_000 })) {
  const ver = await runner('gh', ['--version']);
  if (ver.status !== 0) return notAvailable(ver);
  return interpretAuth(await runner('gh', ['auth', 'status']));
}

function notAvailable(ver) {
  // ENOENT = simply not installed; any other spawn error is reported as what it is (TASK-264 L-3).
  const real = ver.error && ver.error.code !== 'ENOENT' ? { reason: `gh could not be run: ${ver.error.message}` } : {};
  return { available: false, authenticated: false, ...real };
}

function interpretAuth(auth) {
  if (auth.error) {
    return { available: true, authenticated: false, reason: `could not check gh login (gh auth status failed to run: ${auth.error.message})` };
  }
  const authenticated =
    auth.status === 0 && !String(auth.stderr ?? '').includes('not logged into any GitHub hosts');
  return { available: true, authenticated };
}

// ---------------------------------------------------------------------------
// ghIssueCreate
// ---------------------------------------------------------------------------

/**
 * Create a GitHub issue non-interactively via the gh CLI.
 *
 * @param {{ title: string, body: string, repo: string }} opts
 * @param {function} [runner]  injectable
 * @returns {{ url: string }}
 * @throws {Error} when the gh invocation exits non-zero — message includes "exit <N>"
 */
export function ghIssueCreate({ title, body, repo }, runner = defaultRunner) {
  return parseCreateResult(runner('gh', createArgs({ title, repo }), { input: body, timeout: GH_CREATE_TIMEOUT_MS }), repo);
}

/** Same as ghIssueCreate but awaits the runner (sync stubs still work); the default is an async spawn. */
export async function ghIssueCreateAsync({ title, body, repo }, runner = asyncRunner) {
  return parseCreateResult(await runner('gh', createArgs({ title, repo }), { input: body, timeout: GH_CREATE_TIMEOUT_MS }), repo);
}

// The body travels on stdin (--body-file -), never argv: a long body would hit the
// command-line length limit (ENAMETOOLONG on Windows). TASK-264 L-1.
function createArgs({ title, repo }) {
  return ['issue', 'create', '--repo', repo, '--title', title, '--body-file', '-'];
}

function parseCreateResult(result, repo) {
  if (result.error && (result.error.code === 'ETIMEDOUT' || result.signal)) {
    // TASK-264 L-2: a timeout is NOT proof the issue was not created.
    throw new Error(`gh issue create timed out after ${GH_CREATE_TIMEOUT_MS / 1000}s; the issue MAY have been created on GitHub - check https://github.com/${repo}/issues before retrying`);
  }
  if (result.error) throw new Error(`gh issue create could not run: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(
      `gh issue create failed (exit ${result.status}): ${result.stderr}`,
    );
  }

  // gh prints the new issue URL as the last non-empty stdout line
  const url = result.stdout
    .trim()
    .split('\n')
    .filter(Boolean)
    .at(-1);

  if (!url || !url.startsWith('https://')) {
    throw new Error(`gh issue create returned unexpected output: ${result.stdout}`);
  }

  return { url };
}

// ---------------------------------------------------------------------------
// fileFrameworkBug
// ---------------------------------------------------------------------------

export const DEFAULT_REPO = 'lordiwa/halphy';

/**
 * Top-level orchestrator: detect gh, file issue (or fall back to local file).
 *
 * @param {object} opts
 * @param {string} opts.title
 * @param {string} opts.body          pre-built, pre-scrubbed issue body
 * @param {string} opts.pluginRoot    CLAUDE_PLUGIN_ROOT
 * @param {string} opts.projectDir    CLAUDE_PROJECT_DIR
 * @param {string} [opts.repo]        default DEFAULT_REPO ('lordiwa/halphy')
 * @param {function} [opts.runner]    spawnSync-compatible injectable
 * @param {function} [opts.fallbackWriter]  (path, content) => void
 * @returns {Promise<{ filed: 'github'|'local', url?: string, path?: string, reason?: string }>}
 */
export async function fileFrameworkBug({
  title,
  body,
  pluginRoot,
  projectDir,
  repo = DEFAULT_REPO,
  runner,
  fallbackWriter,
}) {
  // Names the actual cause of a fallback instead of a blanket
  // "unavailable/unauthenticated" guess — gh can be present and authenticated
  // and still fail `gh issue create` (wrong repo, disabled issues, etc.).
  let reason;

  try {
    const { available, authenticated, reason: detectReason } = await detectGhAsync(runner ?? undefined);

    if (!available) {
      reason = detectReason ?? 'gh CLI not found';
    } else if (!authenticated) {
      reason = detectReason ?? 'gh not authenticated';
    } else {
      try {
        const { url } = await ghIssueCreateAsync({ title, body, repo }, runner ?? asyncRunner);
        return { filed: 'github', url };
      } catch (err) {
        reason = err.message;
      }
    }
  } catch (err) {
    // gh detection itself failed unexpectedly — fall through to local
    reason = err?.message ?? 'gh detection failed unexpectedly';
  }

  // Fallback: write to a local file under <projectDir>/.claude/framework-bug-reports/
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const fallbackDir = join(projectDir, '.claude', 'framework-bug-reports');
  const filePath = join(fallbackDir, `bug-report-${ts}.md`);
  const content = `# ${title}\n\n${body}\n`;

  const writer =
    fallbackWriter ??
    ((p, c) => {
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, c, 'utf8');
    });

  writer(filePath, content);

  return { filed: 'local', path: filePath, reason };
}
