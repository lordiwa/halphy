#!/usr/bin/env node

// bin/report-framework-bug.js
var import_node_url = require("node:url");

// src/framework-bug-report.js
var import_node_child_process = require("node:child_process");
var import_node_fs = require("node:fs");
var import_node_path = require("node:path");
var import_node_os = require("node:os");
var REDACT_PREFIX = "[REDACTED";
function maskJwts(run) {
  if (!run.includes(".eyJ")) return run;
  const segs = run.split(".");
  const parts = [];
  for (let i = 0; i < segs.length; ) {
    if (i + 2 < segs.length && segs[i + 1].length >= 11 && segs[i + 1].startsWith("eyJ") && segs[i + 2].length >= 4) {
      const h = segs[i];
      let p = h.indexOf("eyJ");
      while (p >= 0 && h.length - p >= 11 && p > 0 && /[A-Za-z0-9]/.test(h[p - 1])) p = h.indexOf("eyJ", p + 1);
      if (p >= 0 && h.length - p >= 11) {
        parts.push(h.slice(0, p) + REDACT_PREFIX + ":jwt]");
        i += 3;
        continue;
      }
    }
    parts.push(segs[i]);
    i += 1;
  }
  return parts.join(".");
}
function maskPemBlocks(text) {
  const head = /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g;
  const endRe = /-----END (?:[A-Z]+ )*PRIVATE KEY-----/g;
  let res = "";
  let pos = 0;
  let noEnd = false;
  for (let m = head.exec(text); m; m = head.exec(text)) {
    const bodyStart = m.index + m[0].length;
    let end = text.length;
    if (!noEnd) {
      endRe.lastIndex = bodyStart;
      const e = endRe.exec(text);
      if (e) end = e.index + e[0].length;
      else noEnd = true;
    }
    res += text.slice(pos, m.index) + REDACT_PREFIX + ":pem_private_key]";
    pos = end;
    head.lastIndex = end;
  }
  return pos === 0 && res === "" ? text : res + text.slice(pos);
}
var QUOTE_CLOSE = { '"': '"', "'": "'", "\u201C": "\u201D", "\u2018": "\u2019" };
var DANGLING_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|secret[_-]?key|private[_-]?key|_(?:TOKEN|SECRET|KEY|PASSWORD|CREDENTIAL|AUTH))["'”’]?[^\S\r\n]*[=:][^\S\r\n]*(?:[=>:][^\S\r\n]*)?$/i;
var BARE_KEY_END_RE = /(?:_(?:TOKEN|SECRET|KEY|PASSWORD|CREDENTIAL|AUTH)|PASSWORD)$/i;
function valueSpan(text, i, minLen, kv) {
  const span = valueSpan0(text, i, minLen, kv);
  if (!span) return span;
  const n = text.length;
  let [s, e] = span;
  for (; ; ) {
    let q = e;
    while (q < n && text[q] !== "\n" && /\s/.test(text[q])) q++;
    if (q < n && text[q] !== "\n") break;
    let te = e;
    while (te > s && /\s/.test(text[te - 1])) te--;
    const ts = Math.max(s, text.lastIndexOf("\n", te - 1) + 1);
    const tail = text.slice(ts, te);
    let p = q, found = false;
    if (!DANGLING_RE.test(tail)) {
      if (!BARE_KEY_END_RE.test(tail)) break;
      let ls = q;
      while (ls < n && /\s/.test(text[ls])) ls++;
      if (text[ls] !== "=") break;
    }
    while (p < n) {
      const ls0 = p + 1;
      let ls = ls0;
      while (ls < n && text[ls] !== "\n" && /\s/.test(text[ls])) ls++;
      if (ls >= n) break;
      if (text[ls] === "\n") {
        p = ls;
        continue;
      }
      let le = text.indexOf("\n", ls);
      if (le < 0) le = n;
      while (le > ls && /\s/.test(text[le - 1])) le--;
      e = le;
      found = true;
      break;
    }
    if (!found) break;
  }
  return [s, e];
}
var leText = null;
var leFrom = 0;
var leEnd = 0;
var clearLineEnd = () => {
  leText = null;
  leFrom = 0;
  leEnd = 0;
};
function lineEnd(text, i) {
  if (text === leText && i >= leFrom && i <= leEnd) {
    leFrom = i;
    return leEnd;
  }
  let le = text.indexOf("\n", i);
  if (le < 0) le = text.length;
  leText = text;
  leFrom = i;
  leEnd = le;
  return le;
}
function valueSpan0(text, i, minLen, kv) {
  const n = text.length;
  const skipH = (p) => {
    while (p < n && text[p] !== "\n" && text[p] !== "\r" && /\s/.test(text[p])) p++;
    return p;
  };
  i = skipH(i);
  if (kv && /[=>:]/.test(text[i] ?? "")) i = skipH(i + 1);
  if (i >= n || text[i] === "\n" || text[i] === "\r") {
    let p = i;
    for (; ; ) {
      const nl = text.indexOf("\n", p);
      if (nl < 0) return null;
      const ls = skipH(nl + 1);
      if (ls >= n) return null;
      if (text[ls] === "\n" || text[ls] === "\r") {
        p = ls;
        continue;
      }
      let le2 = text.indexOf("\n", ls);
      if (le2 < 0) le2 = n;
      if (text[le2 - 1] === "\r") le2--;
      return le2 > ls ? [ls, le2] : null;
    }
  }
  let le = lineEnd(text, i);
  if (text[le - 1] === "\r") le--;
  const close = QUOTE_CLOSE[text[i]];
  if (close) {
    let p = i + 1;
    const ascii = close === text[i];
    while (p < le && text[p] !== close) p += ascii && text[p] === "\\" ? 2 : 1;
    if (p < le) return p - i - 1 >= (ascii ? minLen : 1) ? [i, p + 1] : null;
    return le - i - 1 >= (ascii ? minLen : 1) ? [i, le] : null;
  }
  let e = le;
  while (e > i && /\s/.test(text[e - 1])) e--;
  return e - i >= minLen ? [i, e] : null;
}
function maskAssign(text, headRe, label, kv) {
  headRe.lastIndex = 0;
  let res = "";
  let pos = 0;
  for (let h = headRe.exec(text); h; h = headRe.exec(text)) {
    const offset = h.index;
    if (kv && h[0].startsWith("PWD") && text.slice(Math.max(0, offset - 3), offset) === "OLD" && !/[A-Za-z0-9_]/.test(text[offset - 4] ?? "")) {
      headRe.lastIndex = offset + 1;
      continue;
    }
    const span = valueSpan(text, offset + h[0].length, kv ? 4 : 1, kv);
    if (!span) {
      headRe.lastIndex = offset + 1;
      continue;
    }
    res += text.slice(pos, offset) + (kv || text.slice(offset, span[0]).includes("\n") ? text.slice(offset, span[0]) : "") + REDACT_PREFIX + ":" + label + "]";
    pos = span[1];
    headRe.lastIndex = pos;
  }
  return pos === 0 && res === "" ? text : res + text.slice(pos);
}
var KV_HEAD_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|secret[_-]?access[_-]?key|secret[_-]?key|client[_-]?secret|private[_-]?key)["'”’]?[^\S\r\n]*[=:]/gi;
var ENV_HEAD_RE = /\b(?:\w*_(?:TOKEN|SECRET|KEY|PASSWORD|CREDENTIAL|AUTH)|\w*PASSWORD)\s*=/gi;
var maskKv = (text) => maskAssign(text, KV_HEAD_RE, "kv_secret", true);
var maskEnv = (text) => maskAssign(text, ENV_HEAD_RE, "env_secret", false);
var ENTROPY_RUN = /[A-Za-z0-9+/_=-]{32,}/g;
function entropyVerdict(run) {
  if (!/[A-Za-z]/.test(run) || !/[0-9]/.test(run)) return false;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(run) || /^[0-9a-f]{40}$/i.test(run)) return false;
  if ((run.match(/[-_/]/g) ?? []).length * 8 > run.length) return false;
  return true;
}
function maskEntropy(text) {
  return text.replace(ENTROPY_RUN, (run, offset) => {
    return entropyVerdict(run) ? REDACT_PREFIX + ":high_entropy]" : run;
  });
}
var SECRET_PATTERNS = [
  // GitHub fine-grained PAT (longer prefix — must come before classic ghp_)
  // Loosened lower bound: `github_pat_` prefix alone is a strong signal; 20+ suffix chars
  { re: /github_pat_[A-Za-z0-9_]{20,}/g, label: "github_pat" },
  // GitHub classic tokens
  { re: /ghp_[A-Za-z0-9]{20,}/g, label: "ghp_token" },
  { re: /gho_[A-Za-z0-9]{20,}/g, label: "gho_token" },
  { re: /ghs_[A-Za-z0-9]{20,}/g, label: "ghs_token" },
  { re: /ghu_[A-Za-z0-9]{20,}/g, label: "ghu_token" },
  { re: /ghr_[A-Za-z0-9]{20,}/g, label: "ghr_token" },
  // TASK-264 R-6: npm, GitLab tokens and JWTs (header.payload.signature, both JSON parts start "eyJ")
  { re: /\bnpm_[A-Za-z0-9]{30,}/g, label: "npm_token" },
  { re: /\bglpat-[A-Za-z0-9_-]{20,}/g, label: "gitlab_token" },
  // JWTs are found per run of [A-Za-z0-9_.-] (one scan start per run, no length caps), see maskJwts.
  { re: /[A-Za-z0-9_.-]+/g, label: "jwt", replace: (run) => maskJwts(run) },
  // Anthropic API keys (must come before generic sk-)
  { re: /sk-ant-[A-Za-z0-9\-_]{10,}/g, label: "sk_ant_key" },
  // Modern OpenAI keys: sk-proj-..., sk-svcacct-..., sk-admin-..., and legacy sk-<chars>
  // Placed AFTER sk-ant- so Anthropic keys match their specific pattern first.
  // Allows hyphens and underscores in the body (segmented key format).
  // \b anchor prevents matching the "sk" tail of ordinary words like task-, risk-, disk-, ask-, desk-.
  { re: /\bsk-(?:proj|svcacct|admin)?-?[A-Za-z0-9_-]{20,}/g, label: "sk_key" },
  // AWS access key IDs (AKIA* and ASIA*)
  { re: /(?:AKIA|ASIA)[A-Z0-9]{16}/g, label: "aws_akid" },
  // Slack tokens: xoxb- (bot), xoxa- (app), xoxp- (user), xoxr- (refresh), xoxs- (socket)
  // \b anchor prevents matching if "xox" is a suffix of a longer word (e.g. myxoxb-...).
  { re: /\bxox[baprs]-[A-Za-z0-9_-]{10,}/g, label: "slack_token" },
  // Google API keys (AIza prefix + 35 chars)
  { re: /AIza[0-9A-Za-z_-]{35}/g, label: "google_api_key" },
  // PEM private key blocks — redact through the END marker, or to the end of the text when there is none (see maskPemBlocks).
  // (?:[A-Z]+ )* matches the optional type word(s) (e.g. "RSA ", "ENCRYPTED ") before
  // "PRIVATE KEY", including the empty-string case (plain PKCS#8 "PRIVATE KEY").
  { label: "pem_private_key", apply: maskPemBlocks },
  // URI-userinfo credentials: scheme://user:pass@host — e.g. a connection
  // string like bolt://neo4j:hunter2@db:7687. The username is `*` (not `+`)
  // because RFC 3986 userinfo allows an empty username, e.g. the common
  // redis://:password@host form. Only the credential portion (between
  // "://" and "@") is replaced; the captured scheme ($1) is kept so scheme
  // and host both stay legible for triage.
  {
    re: /(\w{1,64}:\/\/)[^/\s:@]*:[^/\s@]+@/gi,
    label: "uri_userinfo",
    replace: (_match, scheme) => `${scheme}${REDACT_PREFIX}:uri_userinfo]@`
  },
  // Bearer / Authorization header values — redact the token value that follows.
  // Matches: "Authorization: Bearer <token>", "Authorization: <token>",
  // or standalone "Bearer <token>" lines.
  { re: /(?:Authorization:[^\S\r\n]*(?:Bearer[^\S\r\n]*)?|Bearer[^\S\r\n]+)[A-Za-z0-9\-._~+/]+=*/gi, label: "bearer_token" },
  // Env-var assignment patterns: FOO_TOKEN=value, BAR_SECRET="value",
  // FOO_AUTH=value, bare PASSWORD=value, etc.
  // The whole match is replaced unconditionally; no capture group is needed.
  // TASK-264: env-style names (FOO_TOKEN=, PGPASSWORD=): value masked to end of line / closing quote, see maskAssign.
  { label: "env_secret", apply: maskEnv },
  // TASK-264: "password: hunter2", JSON, AWS-style pairs; key and separator stay legible, the value is masked (see maskAssign).
  // Only the exact upper-case shell variable OLDPWD is exempt from the "pwd" key. Last: keyword-independent entropy pass.
  { label: "kv_secret", apply: maskKv },
  { label: "high_entropy", apply: maskEntropy }
];
function scrubSecrets(text) {
  let out = text;
  try {
    for (const { re, label, replace, apply } of SECRET_PATTERNS) {
      if (apply) {
        out = apply(out);
        continue;
      }
      out = out.replace(re, replace ?? `${REDACT_PREFIX}:${label}]`);
    }
  } finally {
    clearLineEnd();
  }
  return out;
}
function collectContext({
  pluginRoot,
  projectDir,
  readFile = (p) => (0, import_node_fs.readFileSync)(p, "utf8"),
  exists = (p) => (0, import_node_fs.existsSync)(p)
}) {
  let pluginVersion = "unknown";
  try {
    const pluginJsonPath = (0, import_node_path.join)(pluginRoot, ".claude-plugin", "plugin.json");
    if (exists(pluginJsonPath)) {
      const manifest = JSON.parse(readFile(pluginJsonPath));
      pluginVersion = manifest.version ?? "unknown";
    }
  } catch {
  }
  let projectName = "unknown";
  try {
    const projectMdPath = (0, import_node_path.join)(projectDir, "PROJECT.md");
    if (exists(projectMdPath)) {
      const raw = readFile(projectMdPath);
      const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      const m = fm && fm[1].match(/^(?:project_name|name):[ \t]*(.+?)[ \t]*$/m);
      if (m) projectName = m[1].replace(/^["']|["']$/g, "");
    }
  } catch {
  }
  let activeSession = "none";
  let activeTask = "none";
  try {
    const sessionPtrPath = (0, import_node_path.join)(projectDir, "state", "session.json");
    if (exists(sessionPtrPath)) {
      const ptr = JSON.parse(readFile(sessionPtrPath));
      if (ptr.active_session_id) {
        activeSession = ptr.active_session_id;
        const bundlePath = (0, import_node_path.join)(
          projectDir,
          "state",
          "sessions",
          ptr.active_session_id,
          "session.json"
        );
        if (exists(bundlePath)) {
          const bundle = JSON.parse(readFile(bundlePath));
          activeTask = bundle.active_task ?? "none";
        }
      }
    }
  } catch {
  }
  return [
    "```",
    `plugin_version: ${pluginVersion}`,
    `os: ${(0, import_node_os.platform)()} ${(0, import_node_os.release)()}`,
    `project: ${projectName}`,
    `active_session: ${activeSession}`,
    `active_task: ${activeTask}`,
    "```"
  ].join("\n");
}
function buildIssueBody({
  title,
  observed,
  expected,
  steps,
  environment,
  severity,
  evidence,
  context
}) {
  const parts = [
    `## What happened
${observed}`,
    `## What was expected
${expected}`,
    `## Steps to reproduce
${steps}`,
    `## Environment
${environment}`,
    `## Severity
${severity}`
  ];
  if (evidence) {
    parts.push(`## Evidence
\`\`\`
${evidence}
\`\`\``);
  }
  parts.push(`## Auto-collected context
${context}`);
  const raw = parts.join("\n\n");
  return scrubSecrets(raw);
}
function asyncRunner(cmd, args, { input, timeout } = {}) {
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let timedOut = false;
    let settled = false;
    const done = (r) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(r);
      }
    };
    let child;
    try {
      child = (0, import_node_child_process.spawn)(cmd, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    } catch (error) {
      resolve({ status: null, stdout: "", stderr: "", error });
      return;
    }
    const timer = timeout ? setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
      }
      const error = Object.assign(new Error(`spawn ${cmd} ETIMEDOUT`), { code: "ETIMEDOUT" });
      done({ status: null, stdout: out, stderr: err, error, signal: "SIGTERM" });
    }, timeout) : null;
    child.stdout.setEncoding("utf8").on("data", (d) => {
      out += d;
    });
    child.stderr.setEncoding("utf8").on("data", (d) => {
      err += d;
    });
    child.on("error", (error) => done({ status: null, stdout: out, stderr: err, error }));
    child.on("close", (status, signal) => {
      if (!timedOut) done({ status, stdout: out, stderr: err, signal });
    });
    child.stdin.on("error", () => {
    });
    child.stdin.end(input ?? "");
  });
}
var GH_CREATE_TIMEOUT_MS = 6e4;
async function detectGhAsync(runner = (cmd, args) => asyncRunner(cmd, args, { timeout: 8e3 })) {
  const ver = await runner("gh", ["--version"]);
  if (ver.status !== 0) return notAvailable(ver);
  return interpretAuth(await runner("gh", ["auth", "status"]));
}
function notAvailable(ver) {
  const real = ver.error && ver.error.code !== "ENOENT" ? { reason: `gh could not be run: ${ver.error.message}` } : {};
  return { available: false, authenticated: false, ...real };
}
function interpretAuth(auth) {
  if (auth.error) {
    return { available: true, authenticated: false, reason: `could not check gh login (gh auth status failed to run: ${auth.error.message})` };
  }
  const authenticated = auth.status === 0 && !String(auth.stderr ?? "").includes("not logged into any GitHub hosts");
  return { available: true, authenticated };
}
async function ghIssueCreateAsync({ title, body, repo }, runner = asyncRunner) {
  return parseCreateResult(await runner("gh", createArgs({ title, repo }), { input: body, timeout: GH_CREATE_TIMEOUT_MS }), repo);
}
function createArgs({ title, repo }) {
  return ["issue", "create", "--repo", repo, "--title", title, "--body-file", "-"];
}
function parseCreateResult(result, repo) {
  if (result.error && (result.error.code === "ETIMEDOUT" || result.signal)) {
    throw new Error(`gh issue create timed out after ${GH_CREATE_TIMEOUT_MS / 1e3}s; the issue MAY have been created on GitHub - check https://github.com/${repo}/issues before retrying`);
  }
  if (result.error) throw new Error(`gh issue create could not run: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(
      `gh issue create failed (exit ${result.status}): ${result.stderr}`
    );
  }
  const url = result.stdout.trim().split("\n").filter(Boolean).at(-1);
  if (!url || !url.startsWith("https://")) {
    throw new Error(`gh issue create returned unexpected output: ${result.stdout}`);
  }
  return { url };
}
var DEFAULT_REPO = "lordiwa/halphy";
async function fileFrameworkBug({
  title,
  body,
  pluginRoot,
  projectDir,
  repo = DEFAULT_REPO,
  runner,
  fallbackWriter
}) {
  let reason;
  try {
    const { available, authenticated, reason: detectReason } = await detectGhAsync(runner ?? void 0);
    if (!available) {
      reason = detectReason ?? "gh CLI not found";
    } else if (!authenticated) {
      reason = detectReason ?? "gh not authenticated";
    } else {
      try {
        const { url } = await ghIssueCreateAsync({ title, body, repo }, runner ?? asyncRunner);
        return { filed: "github", url };
      } catch (err) {
        reason = err.message;
      }
    }
  } catch (err) {
    reason = err?.message ?? "gh detection failed unexpectedly";
  }
  const ts = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-");
  const fallbackDir = (0, import_node_path.join)(projectDir, ".claude", "framework-bug-reports");
  const filePath = (0, import_node_path.join)(fallbackDir, `bug-report-${ts}.md`);
  const content = `# ${title}

${body}
`;
  const writer = fallbackWriter ?? ((p, c) => {
    (0, import_node_fs.mkdirSync)((0, import_node_path.dirname)(p), { recursive: true });
    (0, import_node_fs.writeFileSync)(p, c, "utf8");
  });
  writer(filePath, content);
  return { filed: "local", path: filePath, reason };
}

// bin/report-framework-bug.js
var import_meta = {};
var SINGLE_FLAGS = /* @__PURE__ */ new Set([
  "--title",
  "--observed",
  "--expected",
  "--steps",
  "--environment",
  "--severity",
  "--evidence",
  "--plugin-root",
  "--project-dir",
  "--repo"
]);
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!SINGLE_FLAGS.has(flag)) {
      throw new Error(`unknown flag: ${flag}`);
    }
    const value = argv[++i];
    if (value === void 0) throw new Error(`flag ${flag} requires a value`);
    const key = flag.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    out[key] = value;
  }
  return out;
}
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const {
    title,
    observed,
    expected,
    steps,
    environment,
    severity,
    evidence,
    pluginRoot = process.env.CLAUDE_PLUGIN_ROOT ?? process.cwd(),
    projectDir = process.env.CLAUDE_PROJECT_DIR ?? process.cwd(),
    repo
  } = args;
  const missing = ["title", "observed", "expected", "steps", "environment", "severity"].filter((k) => !args[k]);
  if (missing.length > 0) {
    throw new Error(`Missing required flags: ${missing.map((k) => `--${k}`).join(", ")}`);
  }
  const context = collectContext({ pluginRoot, projectDir });
  const body = buildIssueBody({
    title,
    observed,
    expected,
    steps,
    environment,
    severity,
    evidence,
    context
  });
  const result = await fileFrameworkBug({
    // L-6: the title goes to gh as an argument and into the local file: scrub it like the body, one line.
    title: scrubSecrets(title).replace(/\s*[\r\n]+\s*/g, " ").trim(),
    body,
    pluginRoot,
    projectDir,
    ...repo ? { repo } : {}
  });
  if (result.filed === "github") {
    console.log(`Filed framework bug on GitHub: ${result.url}`);
  } else {
    console.log(`Could not file on GitHub (${result.reason}). Bug report saved locally: ${result.path}`);
  }
}
var __isEntry = import_meta.url ? Boolean(process.argv[1]) && import_meta.url === (0, import_node_url.pathToFileURL)(process.argv[1]).href : typeof require !== "undefined" && typeof module !== "undefined" && require.main === module;
if (__isEntry) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
