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
//
// TASK-275 (human decision 2026-12-11, "Union de lo tapado"): the scrubber is a UNION OF MASKS. The legacy passes of 008eea1
// (token patterns, JWT, PEM, URI userinfo, bearer, env, key=value, entropy) run in sequence as one unit (legacyRanges) and each
// new form pass (YAML / k8s, escaped JSON, XML, tables, flags, Authorization schemes ...) runs on its own over the ORIGINAL text.
// Every pass returns character ranges [start, end, label]; the output masks the union of all of them, overlapping ranges merged,
// so a run masked whole by any pass stays masked whole and nothing 008eea1 masked can leak (rule 1 holds by construction).
// No pass sees another pass's output, so there is no ordering to get wrong.

const REDACT_PREFIX = '[REDACTED';
const rd = (label) => REDACT_PREFIX + ':' + label + ']';

// A JWT is header.payload.signature: header has "eyJ" (not preceded by a letter/digit) followed by 8+ chars of
// [A-Za-z0-9_-], payload starts with "eyJ" + 8+ chars, signature 4+ chars. Splitting the run on "." and looking
// at three consecutive segments is linear in the run length, whatever the segment sizes.
function jwtEdits(run, base, edits) {
  if (!run.includes('.eyJ')) return;
  const segs = run.split('.');
  const off = new Array(segs.length + 1);
  off[0] = 0;
  for (let i = 0; i < segs.length; i++) off[i + 1] = off[i] + segs[i].length + 1;
  for (let i = 0; i < segs.length;) {
    if (i + 2 < segs.length && segs[i + 1].length >= 11 && segs[i + 1].startsWith('eyJ') && segs[i + 2].length >= 4) {
      const h = segs[i];
      let p = h.indexOf('eyJ');
      while (p >= 0 && h.length - p >= 11 && p > 0 && /[A-Za-z0-9]/.test(h[p - 1])) p = h.indexOf('eyJ', p + 1);
      if (p >= 0 && h.length - p >= 11) {
        edits.push([base + off[i] + p, base + off[i + 2] + segs[i + 2].length, 'jwt']);
        i += 3;
        continue;
      }
    }
    i += 1;
  }
}

// PEM private key blocks. TASK-264 (round 11, "err toward masking"): a BEGIN with an END after it is masked through that
// END (no window); a BEGIN with no END after it masks EVERYTHING to the end of the text, whatever the spacing, blanks or
// joining of the body. The END is searched once (no later BEGIN can have an END either) and the scan resumes at it: linear.
function pemEdits(text, edits) {
  const head = /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g;
  const endRe = /-----END (?:[A-Z]+ )*PRIVATE KEY-----/g;
  let noEnd = false;
  for (let m = head.exec(text); m; m = head.exec(text)) {
    const bodyStart = m.index + m[0].length;
    let end = text.length;
    if (!noEnd) {
      endRe.lastIndex = bodyStart;
      const e = endRe.exec(text);
      if (e) end = e.index + e[0].length; else noEnd = true;
    }
    edits.push([m.index, end, 'pem_private_key']);
    head.lastIndex = end;
  }
}

// Key=value masking, TASK-264 round 11. Ten rounds of "find where the secret ends" each opened a new leak, so the rule is
// now structural: after a secret keyword and its separator the value is masked to the END OF THE LINE (or to the closing
// quote when the value opens with a quote); nothing in it (& / , ; | a following key, a quote that did not open the value)
// ends it early. An empty value masks the whole next non-blank line. Over-masking the rest of a line is accepted.
// Manual head-first loop (not String#replace) so an exact OLDPWD can be skipped "as if the key had not matched".
const QUOTE_CLOSE = { '"': '"', "'": "'", '“': '”', '‘': '’' };
// Returns [valueStart, valueEnd] to mask, or null. minLen = shortest value (kv 4, env 1).
const DANGLING_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|secret[_-]?key|private[_-]?key|_(?:TOKEN|SECRET|KEY|PASSWORD|CREDENTIAL|AUTH))["'”’]?[^\S\r\n]*[=:][^\S\r\n]*(?:[=>:][^\S\r\n]*)?$/i;
const BARE_KEY_END_RE = /(?:_(?:TOKEN|SECRET|KEY|PASSWORD|CREDENTIAL|AUTH)|PASSWORD)$/i;
function valueSpan(text, i, minLen, kv) {
  const span = valueSpan0(text, i, minLen, kv);
  if (!span) return span;
  const n = text.length;
  let [s, e] = span;
  // only spans that end at a line end can have swallowed a key whose value sits on the next line
  for (;;) {
    let q = e; while (q < n && text[q] !== '\n' && /\s/.test(text[q])) q++;
    if (q < n && text[q] !== '\n') break;            // span ended before the end of its line (closed quote)
    let te = e; while (te > s && /\s/.test(text[te - 1])) te--;   // trimmed tail: padding never hides a dangling key
    const ts = Math.max(s, text.lastIndexOf('\n', te - 1) + 1);   // one line only, so a chain stays linear
    const tail = text.slice(ts, te);
    let p = q, found = false;
    if (!DANGLING_RE.test(tail)) {
      // R12-M1: a bare env key at the end of the span whose next non-blank line starts with "=" is that key's assignment
      if (!BARE_KEY_END_RE.test(tail)) break;
      let ls = q; while (ls < n && /\s/.test(text[ls])) ls++;
      if (text[ls] !== '=') break;
    }
    const nx = nextValueLine(text, p);                // next non-blank line (comment lines skipped, TASK-275 CU13)
    if (nx) { e = nx[1]; found = true; }
    if (!found) break;
  }
  // TASK-275 CU12: a value ending in a backslash continues on the next line(s); mask the whole continuation chain
  return [s, extendContinuation(text, e)];
}
function extendContinuation(text, e) {
  const n = text.length;
  while (text[e - 1] === '\\') {
    let q = e; while (q < n && text[q] !== '\n' && /\s/.test(text[q])) q++;
    if (q + 1 >= n) break;
    const ls = q + 1;
    let le = text.indexOf('\n', ls); if (le < 0) le = n;
    while (le > ls && /\s/.test(text[le - 1])) le--;
    if (le <= ls) break;
    e = le;
  }
  return e;
}
// First non-blank line after the newline at/after p, through the first non-comment line (a YAML "# comment" between a key and
// its value is masked together with the value; only comment lines follow: just the first one). Returns [start, trimmedEnd] or null.
// R1-H2: when the scan finds only comment lines to the end of the text, that fact is cached (like noEnd / noClose), so later keys
// do not rescan the same comment run.
let nvText = null, nvFrom = 0;
// R4-M1: "no value line at all after p" is cached too (an empty value followed by a lone "\r" and no later LF line used to rescan to the end of
// the text for every head); the answer holds for every later p, since the lines after it are a subset.
let nnText = null, nnFrom = 0;
function nextValueLine(text, p) {
  const n = text.length;
  if (text === nnText && p >= nnFrom) return null;
  const pin = p;
  p = text.indexOf('\n', p);
  if (p < 0) { if (nnText !== text || pin < nnFrom) { nnText = text; nnFrom = pin; } return null; }
  const cached = text === nvText && p >= nvFrom;
  const p0 = p;
  let first = -1, last = -1;
  while (p < n) {
    let ls = p + 1; while (ls < n && text[ls] !== '\n' && /\s/.test(text[ls])) ls++;
    if (ls >= n) break;
    if (text[ls] === '\n') { p = ls; continue; }
    let le = text.indexOf('\n', ls); if (le < 0) le = n;
    let t = le; while (t > ls && /\s/.test(text[t - 1])) t--;
    if (first < 0) { first = ls; last = t; }
    if (text[ls] !== '#') return [first, t];
    if (cached) return [first, last];
    p = le;
  }
  if (first >= 0) { nvText = text; nvFrom = p0; }
  else if (nnText !== text || pin < nnFrom) { nnText = text; nnFrom = pin; }
  return first < 0 ? null : [first, last];
}
// End of the line holding index i (index of its "\n", or text.length). The last answer is cached while i stays at or below it,
// so many values on one long line cost one scan instead of one scan per head (R11-M1).
let leText = null, leFrom = 0, leEnd = 0;   // cleared by clearLineEnd() when scrubSecrets returns (R12-L4)
const clearLineEnd = () => { leText = null; leFrom = 0; leEnd = 0; nvText = null; nvFrom = 0; bcText = null; bcCache.clear(); nnText = null; nnFrom = 0; lnText = null; lnFrom = 0; lwText = null; lwFrom = 0; };
function lineEnd(text, i) {
  if (text === leText && i >= leFrom && i <= leEnd) { leFrom = i; return leEnd; }
  let le = text.indexOf('\n', i);
  if (le < 0) le = text.length;
  leText = text; leFrom = i; leEnd = le;
  return le;
}
function valueSpan0(text, i, minLen, kv) {
  const n = text.length;
  const skipH = (p) => { while (p < n && text[p] !== '\n' && text[p] !== '\r' && /\s/.test(text[p])) p++; return p; };
  i = skipH(i);
  if (kv && /[=>:]/.test(text[i] ?? '')) i = skipH(i + 1);
  if (i >= n || text[i] === '\n' || text[i] === '\r') {
    // empty value: the whole next non-blank line (and any comment lines before the real value, TASK-275 CU13)
    return nextValueLine(text, i);
  }
  let le = lineEnd(text, i);
  if (text[le - 1] === '\r') le--;
  if (kv && text[i] === '#') {   // TASK-275 CU22: "password: # the pw" then the value on the next line: mask the comment and that line
    const nx = nextValueLine(text, i);
    let te = le; while (te > i && /\s/.test(text[te - 1])) te--;
    return [i, nx ? Math.max(nx[1], te) : te];
  }
  const close = QUOTE_CLOSE[text[i]];
  if (close) {
    let p = i + 1;
    const ascii = close === text[i];
    while (p < le && text[p] !== close) p += ascii && text[p] === '\\' ? 2 : 1;
    if (p < le) return p - i - 1 >= (ascii ? minLen : 1) ? [i, p + 1] : null;
    return le - i - 1 >= (ascii ? minLen : 1) ? [i, le] : null; // never closed on this line: to the end of the line
  }
  let e = le;
  while (e > i && /\s/.test(text[e - 1])) e--;
  return e - i >= minLen ? [i, e] : null;
}


// ---------------------------------------------------------------------------
// The value-span logic of 008eea1, byte-faithful (R4-H1/H2): no continuation, no comment skip, no "#" branch, and a line that starts with
// a lone "\r" counts as blank. The legacy unit calls ONLY these; the CU12/CU13/CU22 extensions live in valueSpan above and run as their own
// form pass (extendedAssignRanges), whose ranges join the union. The only change from 008eea1 is the cache of the "no value line after
// here" answer (R4-M1), which never alters a result.
// ---------------------------------------------------------------------------
let lnText = null, lnFrom = 0;   // legacyValueSpan0: no non-blank line after the first LF at/after lnFrom
let lwText = null, lwFrom = 0;   // legacyValueSpan: same, for the dangling-key chain scan
function legacyValueSpan(text, i, minLen, kv) {
  const span = legacyValueSpan0(text, i, minLen, kv);
  if (!span) return span;
  const n = text.length;
  let [s, e] = span;
  for (;;) {
    let q = e; while (q < n && text[q] !== '\n' && /\s/.test(text[q])) q++;
    if (q < n && text[q] !== '\n') break;
    let te = e; while (te > s && /\s/.test(text[te - 1])) te--;
    const ts = Math.max(s, text.lastIndexOf('\n', te - 1) + 1);
    const tail = text.slice(ts, te);
    let p = q, found = false;
    if (!DANGLING_RE.test(tail)) {
      if (!BARE_KEY_END_RE.test(tail)) break;
      let ls = q; while (ls < n && /\s/.test(text[ls])) ls++;
      if (text[ls] !== '=') break;
    }
    if (text === lwText && q >= lwFrom) break;
    const p0 = p;
    while (p < n) {
      const ls0 = p + 1; let ls = ls0; while (ls < n && text[ls] !== '\n' && /\s/.test(text[ls])) ls++;
      if (ls >= n) break;
      if (text[ls] === '\n') { p = ls; continue; }
      let le = text.indexOf('\n', ls); if (le < 0) le = n;
      while (le > ls && /\s/.test(text[le - 1])) le--;
      e = le; found = true; break;
    }
    if (!found) { if (lwText !== text || p0 < lwFrom) { lwText = text; lwFrom = p0; } break; }
  }
  return [s, e];
}
function legacyValueSpan0(text, i, minLen, kv) {
  const n = text.length;
  const skipH = (p) => { while (p < n && text[p] !== '\n' && text[p] !== '\r' && /\s/.test(text[p])) p++; return p; };
  i = skipH(i);
  if (kv && /[=>:]/.test(text[i] ?? '')) i = skipH(i + 1);
  if (i >= n || text[i] === '\n' || text[i] === '\r') {
    if (text === lnText && i >= lnFrom) return null;
    const i0 = i;
    const none = () => { if (lnText !== text || i0 < lnFrom) { lnText = text; lnFrom = i0; } return null; };
    let p = i;
    for (;;) {
      const nl = text.indexOf('\n', p);
      if (nl < 0) return none();
      const ls = skipH(nl + 1);
      if (ls >= n) return none();
      if (text[ls] === '\n' || text[ls] === '\r') { p = ls; continue; }
      let le = text.indexOf('\n', ls);
      if (le < 0) le = n;
      if (text[le - 1] === '\r') le--;
      return le > ls ? [ls, le] : null;
    }
  }
  let le = lineEnd(text, i);
  if (text[le - 1] === '\r') le--;
  const close = QUOTE_CLOSE[text[i]];
  if (close) {
    let p = i + 1;
    const ascii = close === text[i];
    while (p < le && text[p] !== close) p += ascii && text[p] === '\\' ? 2 : 1;
    if (p < le) return p - i - 1 >= (ascii ? minLen : 1) ? [i, p + 1] : null;
    return le - i - 1 >= (ascii ? minLen : 1) ? [i, le] : null;
  }
  let e = le;
  while (e > i && /\s/.test(text[e - 1])) e--;
  return e - i >= minLen ? [i, e] : null;
}

// TASK-265: a value that merely looks like a secret keeps its text. Closed, exact lists; anything else after the key stays masked.
const EMPTY_VALUES = new Set(['undefined', 'null', 'expired', 'none']);
const NON_CREDENTIAL_KEYS = new Set(['sort_key', 'primary_key', 'foreign_key', 'partition_key', 'cache_key']);
// Returns the end of the exempted token (only that token stays visible: assignEdits masks whatever the span holds after it), or -1
// when nothing is exempt. Cheap first-character tests bail out before any slicing or regex: this runs for every secret-named head.
const NON_CREDENTIAL_HEAD_RE = /^(?:sort|primary|foreign|partition|cache)_key\s*=$/i;
function exemptEnd(text, head, offset, span, kv) {
  const n = span[1] - span[0], c = text.charCodeAt(span[0]) | 32, c0 = text.charCodeAt(span[0]);
  if (n > 160 || c0 < 33) return -1;                         // every exempt shape is a short value
  for (let k = offset + head.length; k < span[0]; k++) if (text.charCodeAt(k) === 10 || text.charCodeAt(k) === 13) return -1;   // the value is on the key's line
  const h0 = head.charCodeAt(0) | 32;
  if (n < 12 && (c === 117 || c === 110 || c === 101)) {      // CU2: "token: undefined" (u / n / e: undefined, null/none, expired)
    const val = text.slice(span[0], span[1]).trim();
    if (EMPTY_VALUES.has(val.replace(/[,;]$/, '').toLowerCase())) return span[1];
  }
  if (kv && h0 === 116 && head.charCodeAt(head.length - 1) === 58 && c >= 97 && c <= 122 && /^token:$/i.test(head)
      && /Unexpected $/i.test(text.slice(Math.max(0, offset - 11), offset))) {     // CU1: parser error "Unexpected token: export" (same line, lowercase word)
    const w = /^[a-z_$]{1,30}(?![\w$])[.,;!?)]?/.exec(text.slice(span[0], span[0] + 33));
    if (w) return span[0] + w[0].length;
  }
  if (kv && h0 === 112 && (c0 === 47 || c0 === 92 || text.charCodeAt(span[0] + 1) === 58) && /^(?:pwd|PWD)[^\S\r\n]*[=:]$/.test(head)
      && /^[^\S\r\n]*(?:export[^\S\r\n]+)?$/.test(text.slice(text.lastIndexOf('\n', offset - 1) + 1, offset))) {   // CU3: pwd: /home/me/project (a path, not a password)
    const val = text.slice(span[0], span[1]).trim();
    if (/^(?:\/|[A-Za-z]:[\\/])[\w.\-/\\~]*$/.test(val) && !val.split(/[\\/]/).some((seg) => /\d/.test(seg) && /[A-Za-z]/.test(seg))) return span[1];   // a segment mixing letters and digits looks like a password: masked
  }
  if (!kv && (c >= 97 && c <= 122 || c === 95) && NON_CREDENTIAL_HEAD_RE.test(head)) {   // CU4: sort_key=name, then only a chain of &ident=ident with plain lowercase values
    const raw = text.slice(span[0], span[1]);
    const w = /^[a-z_][a-z_.-]{0,15}(?![\w.-])(?:&[a-z_]{1,16}=[a-z_]{1,16}(?![\w.-]))*/i.exec(raw);
    if (w && !/[a-z][A-Z]/.test(w[0]) && !/\d/.test(w[0])) return span[0] + w[0].length;
  }
  if (c >= 97 && c <= 122 || c === 95 || c === 36) {           // CU5: code, not a secret: "const token = getToken(req);" (whole value, identifier-only args)
    const val = text.slice(span[0], span[1]).trim();
    if (/^[a-z_$][\w$.]{2,}\(\s*[A-Za-z_$.]+(?:\s*,\s*[A-Za-z_$.]+)*\s*\);?$/.test(val) && !/\d/.test(val)
        && (val.endsWith(';') || /\b(?:const|let|var)\s+[\w$]*$/.test(text.slice(Math.max(0, offset - 40), offset)))) return span[1];
  }
  return -1;
}

// kv keeps the key and separator legible, env_secret replaces the whole assignment.
function assignEdits(text, headRe, label, kv, edits, spanOf = legacyValueSpan, tailLook = false) {
  headRe.lastIndex = 0;
  let tailHead = null;
  for (let h = headRe.exec(text); h; h = headRe.exec(text)) {
    const offset = h.index;
    if (kv && h[0].startsWith('PWD') && text.slice(Math.max(0, offset - 3), offset) === 'OLD' && !/[A-Za-z0-9_]/.test(text[offset - 4] ?? '')) { headRe.lastIndex = offset + 1; continue; }
    const span = spanOf(text, offset + h[0].length, kv ? 4 : 1, kv);
    if (!span) { headRe.lastIndex = offset + 1; continue; }
    const ex = exemptEnd(text, h[0], offset, span, kv);   // TASK-265: shapes that merely look like a secret (see exemptEnd)
    if (ex > 0) {
      let r = Math.min(ex, span[1]);                          // only the exempt token stays visible; the rest of the span is masked as before
      while (r < span[1] && /\s/.test(text[r])) r++;
      if (r < span[1]) edits.push([r, span[1], label]);
      headRe.lastIndex = Math.max(span[1], offset + 1);
      continue;
    }
    edits.push([kv || text.slice(offset, span[0]).includes('\n') ? span[0] : offset, span[1], label]);
    // TASK-279 CU4: an earlier unclosed quote made this value swallow a head whose own value starts at this value's closing quote
    // ('secret:"x client_secret: "hunter2"'): the union pass also masks the value that starts at the closing quote. Only that head is looked at
    // (the last 64 chars of the content), so pseudo-heads inside an ordinary quoted value are never rescanned.
    const q = span[1] - 1;
    if (tailLook && span[1] - span[0] > 2 && (text[q] === '"' || text[q] === "'") && text[q] === text[span[0]]) {
      tailHead ??= new RegExp('(?:' + headRe.source + ')[^\\S\\r\\n]*$', 'i');
      // the tail value is bounded to its own line (valueSpan0): no continuation / dangling-key chain, which was walked again for every following line
      if (tailHead.test(text.slice(Math.max(span[0] + 1, q - 64), q))) { const x = (spanOf === valueSpan ? valueSpan0 : spanOf)(text, q, kv ? 4 : 1, kv); if (x) edits.push([x[0], x[1], label]); }
    }
    headRe.lastIndex = span[1];
  }
}

const KV_HEAD_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|secret[_-]?access[_-]?key|secret[_-]?key|client[_-]?secret|private[_-]?key)["'”’]?[^\S\r\n]*[=:]/gi;
const ENV_HEAD_RE = /\b(?:\w*_(?:TOKEN|SECRET|KEY|PASSWORD|CREDENTIAL|AUTH)|\w*PASSWORD)\s*=/gi;

// Keyword-independent pass: a run of 32+ chars of the base64 / base64url / hex alphabet that holds a letter and a digit
// is masked even when no key was recognised. Exempt: UUIDs, a 40-hex git sha, and kebab/snake/path-like runs
// (more than 1 separator per 8 chars). Every run is judged the same way, inside a URL or not (R12-H1: a GitHub-URL
// exemption leaked base64 secrets glued after the URL); over-masking GitHub blob/run URLs is accepted. Linear: one regex pass.
const ENTROPY_RUN = /[A-Za-z0-9+/_=-]{32,}/g;
function entropyVerdict(run) {
  if (!/[A-Za-z]/.test(run) || !/[0-9]/.test(run)) return false;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(run) || /^[0-9a-f]{40}$/i.test(run)) return false;
  if ((run.match(/[-_/]/g) ?? []).length * 8 > run.length) return false;
  return true;
}
function entropyEdits(text, edits) {
  ENTROPY_RUN.lastIndex = 0;
  for (let m = ENTROPY_RUN.exec(text); m; m = ENTROPY_RUN.exec(text)) {
    if (entropyVerdict(m[0])) edits.push([m.index, m.index + m[0].length, 'high_entropy']);
  }
}

// ---------------------------------------------------------------------------
// TASK-275: secret-by-key forms the key/value passes never saw (Kubernetes name/value, "--password x", escaped JSON, os.environ[..],
// XML attribute/element, Markdown table, TOML triple quotes, YAML block scalars, curl -u, Authorization schemes). Every form masks by
// the secret KEY, whatever the value looks like (a 40-hex value is masked too: the git-sha exemption only exists in the bare entropy pass).
// Broken forms (unclosed XML, a table row with no closing "|", a "|" block with no indented lines) mask to the end of the line.
// Each form is one forward pass over the ORIGINAL text returning ranges; none rescans consumed text, so the cost is linear.
// ---------------------------------------------------------------------------
const SECRET_NAME_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|_key|_credential|_auth)/i;
const isSecretName = (name) => name.length <= 100 && SECRET_NAME_RE.test(name);

// [start, end, label] for every match whose spanOf answers; heads inside an answered span are skipped (they are masked anyway)
function spans(text, re, spanOf) {
  re.lastIndex = 0;
  const out = [];
  let pos = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const sp = spanOf(m);
    if (!sp || sp[1] <= sp[0] || sp[0] < pos) continue;
    out.push(sp);
    pos = sp[1];
    if (pos > re.lastIndex) re.lastIndex = pos;
  }
  return out;
}

// CU1 (Kubernetes "- name: PASSWORD" then "value: <s>") and CU9 (YAML "password: |" / ">-" block scalars), line by line.
// mode "block" finds block scalars after any key KV recognises; mode "k8s" the name/value pairs (and the blocks a value line opens).
const NAME_LINE_RE = /^\s*(?:-\s*)?["']?(?:name|key)["']?\s*:\s*["']?([\w.-]{1,80})["']?(?:\s*,)?\s*(?:#[^\n]*)?$/i;
const VALUE_LINE_RE = /^(\s*(?:-\s*)?["']?value["']?\s*:\s*)(\S[^\n]*)$/i;
const VALUE_EMPTY_RE = /^\s*(?:-\s*)?["']?value["']?\s*:\s*(?:#[^\n]*)?$/i;
const BLOCK_LINE_RE = /^(\s*(?:-\s*)?["']?([\w.-]{1,80})["']?\s*:\s*(?:![^\s]*\s*)?)[|>][+\-\d]*\s*(?:#[^\n]*)?$/;
const BLOCK_MARK_RE = /^[|>][+\-\d]*\s*(?:#[^\n]*)?$/;
// any key KV recognises (not only a whole-line key name): "my password: |", "x: 1 password: |", long keys, "!!binary |".
// Manual scan, not one regex: a "#.*$" tail retried from every key head is quadratic when the line holds a line break the "." stops at
// (R3-H7), and a bounded tag ({0,64}) leaked longer tags (R3-L1). The tag run is scanned once and shared by the heads inside it.
const BLOCK_KEY_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key)["'”’]?[^\S\r\n]*:[^\S\r\n]*/gi;
function blockMarkerAt(line, p) {   // "[|>][+-digits]*", blanks, then the end of the line or a comment (anything after "#" is masked with it)
  if (line[p] !== '|' && line[p] !== '>') return false;
  p++;
  while (p < line.length && /[+\-\d]/.test(line[p])) p++;
  while (p < line.length && /\s/.test(line[p])) p++;
  return p >= line.length || line[p] === '#';
}
function blockKvPrefix(line) {
  BLOCK_KEY_RE.lastIndex = 0;
  let runFrom = -1, runTo = -1;
  for (let m = BLOCK_KEY_RE.exec(line); m; m = BLOCK_KEY_RE.exec(line)) {
    let p = m.index + m[0].length;
    if (line[p] === '!') {
      if (!(p >= runFrom && p < runTo)) { runFrom = p; runTo = p; while (runTo < line.length && !/\s/.test(line[runTo])) runTo++; }
      p = runTo;
      while (p < line.length && /\s/.test(line[p])) p++;
    }
    if (blockMarkerAt(line, p)) return p;
  }
  return -1;
}
function yamlRanges(text, mode) {
  if (!text.includes(':')) return [];
  const out = [], n = text.length;
  let pending = false, maskNext = false, blk = null;
  const endBlock = () => {
    if (blk && !blk.masked) out.push([blk.start, blk.end, 'yaml_block']);   // CU19: "|" with nothing indented
    blk = null;
  };
  const lead = (l) => { let k = 0; while (k < l.length && (l[k] === ' ' || l[k] === '\t')) k++; return k; };
  const step = (pos, le) => {
    const ce = le > pos && text[le - 1] === '\r' ? le - 1 : le;
    const line = text.slice(pos, ce);
    const trimmed = line.trim();
    const tEnd = () => pos + line.trimEnd().length;
    if (blk) {
      if (trimmed === '') return;
      const ind = lead(line);
      if (ind > blk.indent) { out.push([pos + ind, tEnd(), 'yaml_block']); blk.masked = true; return; }
      endBlock();
    }
    if (mode === 'block') {
      const b = BLOCK_LINE_RE.exec(line);
      if (b && isSecretName(b[2])) { blk = { indent: lead(line), start: pos + b[1].length, end: tEnd(), masked: false }; return; }
      const k = blockKvPrefix(line);
      if (k >= 0) blk = { indent: lead(line), start: pos + k, end: tEnd(), masked: false };
      return;
    }
    if (maskNext) {                                   // "value:" alone: the next non-blank line is the value
      if (trimmed === '') return;
      maskNext = false;
      if (!BLOCK_MARK_RE.test(trimmed)) { out.push([pos + lead(line), tEnd(), 'k8s_value']); return; }
    }
    if (pending) {
      if (trimmed === '' || trimmed[0] === '#') return;
      pending = false;
      const v = VALUE_LINE_RE.exec(line);
      if (v) {
        if (BLOCK_MARK_RE.test(v[2])) blk = { indent: lead(line), start: pos + v[1].length, end: tEnd(), masked: false };
        else if (!v[2].startsWith('#')) out.push([pos + v[1].length, tEnd(), 'k8s_value']);
        else maskNext = true;
        return;
      }
      if (VALUE_EMPTY_RE.test(line)) { maskNext = true; return; }
    }
    const nm = NAME_LINE_RE.exec(line);
    if (nm && isSecretName(nm[1])) pending = true;
  };
  for (let pos = 0; pos <= n;) {
    let le = text.indexOf('\n', pos);
    if (le < 0) le = n;
    step(pos, le);
    pos = le + 1;
  }
  endBlock();
  return out;
}
// one-line k8s / JSON / flow form: {"name": "PASSWORD", "value": "<s>"}, {name: PASSWORD, value: <s>}
const K8S_INLINE_RE = /["']?(?:name|key)["']?[^\S\r\n]*:[^\S\r\n]*["']?([\w.-]{1,80})["']?[^\S\r\n]*,[^\S\r\n]*["']?value["']?[^\S\r\n]*:[^\S\r\n]*/gi;
function k8sInlineRanges(text) {
  if (!/value/i.test(text)) return [];
  return spans(text, K8S_INLINE_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const sp = valueSpan(text, m.index + m[0].length, 1, false);
    return sp ? [sp[0], sp[1], 'k8s_value'] : null;
  });
}

// CU8: TOML / Python triple-quoted value after a secret key, possibly multiline. Unclosed: masked to the end of the text.
const TRIPLE_HEAD_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|_key|_credential|_auth)["']?[^\S\r\n]*=[^\S\r\n]*("""|''')/gi;
function tripleRanges(text) {
  if (!text.includes("'''") && !text.includes('"""')) return [];
  const noClose = { '"""': false, "'''": false };
  return spans(text, TRIPLE_HEAD_RE, (m) => {
    const d = m[1], s = m.index + m[0].length;
    let e = noClose[d] ? -1 : text.indexOf(d, s);
    if (e < 0) { noClose[d] = true; e = text.length; }
    if (e <= s) return null;
    return [s, e, 'toml_block'];
  });
}

// CU3: JSON escaped inside a string: \"password\": \"<s>\"
const ESC_JSON_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|_key|_credential|_auth)\\+["'][^\S\r\n]*:[^\S\r\n]*(\\+["'])?/gi;
const BARE_VALUE_RE = /[^\s,}\]]+/y;
function escapedJsonRanges(text) {
  if (!text.includes('\\"') && !text.includes("\\'")) return [];
  return spans(text, ESC_JSON_RE, (m) => {
    const s = m.index + m[0].length;
    const le = lineEnd(text, s);
    if (m[1]) {
      // the value closes at the SAME quote character as its opening (R3-H8: \" does not close at \') with EXACTLY the opening's
      // backslash depth; a deeper \\\" inside it is part of the value (R1-H4)
      const quote = m[1][m[1].length - 1], depth = m[1].length - 1;
      let e = le;
      for (let p = s; p < le;) {   // one forward scan (a \\+ regex rescans a long backslash run from every start)
        if (text[p] !== '\\') { p++; continue; }
        let q = p; while (q < le && text[q] === '\\') q++;
        if (q < le && text[q] === quote && q - p === depth) { e = p; break; }
        p = q;
      }
      return [s, e, 'json_escaped'];
    }
    BARE_VALUE_RE.lastIndex = s;
    const v = BARE_VALUE_RE.exec(text);
    return v ? [s, s + v[0].length, 'json_escaped'] : null;
  });
}

// CU4: os.environ["PASSWORD"] = "<s>"  /  env['API_TOKEN'] = ...
const BRACKET_KEY_RE = /\[[^\S\r\n]*(["'])([\w.-]{1,80})\1[^\S\r\n]*\][^\S\r\n]*=(?!=)/g;
function bracketKeyRanges(text) {
  if (!text.includes('[')) return [];
  return spans(text, BRACKET_KEY_RE, (m) => {
    if (!isSecretName(m[2])) return null;
    const sp = valueSpan(text, m.index + m[0].length, 1, false);
    return sp ? [sp[0], sp[1], 'env_assign'] : null;
  });
}

// CU5 / CU6: XML. An element or attribute named like a secret masks its content / its sibling value="" attributes.
// A quote runs to its closing quote on the same line; it may also span line breaks when what follows the closing quote is the end of
// the tag or another attribute (R3-M2: value="a\nb" other="x"/>); otherwise an unclosed quote runs to the end of its line.
const QV = String.raw`"[^"\r\n]*"|"[^"]*"(?=\s*(?:\/?>|[\w:.-]+\s*=))|"[^"\r\n]*|'[^'\r\n]*'|'[^']*'(?=\s*(?:\/?>|[\w:.-]+\s*=))|'[^'\r\n]*`;
const XML_TAG_RE = new RegExp(String.raw`<[A-Za-z](?:${QV}|[^<>"'])*>?`, 'g');   // a ">" inside a quoted attribute does not end the tag
const XML_KEYATTR_RE = /\b(?:key|name)\s*=\s*(["'])([^"'\r\n]{1,80})\1/gi;
const XML_VALUE_ATTR_RE = new RegExp(String.raw`(\bvalue\s*=\s*)(?:${QV}|[^\s"'>/]+)`, 'gi');
const XML_ELEM_RE = /<([A-Za-z_][\w.:-]{0,80})(?:\s[^<>\r\n]*)?>/g;
const CLOSE_TAG_RE = /<\/([A-Za-z_][\w.:-]{0,80})/g;
const PLIST_RE = /<key>\s*([\w.-]{1,80})\s*<\/key>\s*<(string|data)>/g;
function xmlRanges(text) {
  if (!text.includes('<')) return [];
  const out = [];
  XML_TAG_RE.lastIndex = 0;
  for (let t = XML_TAG_RE.exec(text); t; t = XML_TAG_RE.exec(text)) {
    const tag = t[0];
    if (!/(?:key|name)\s*=/i.test(tag)) continue;
    XML_KEYATTR_RE.lastIndex = 0;
    let secret = false;
    for (let m = XML_KEYATTR_RE.exec(tag); m; m = XML_KEYATTR_RE.exec(tag)) if (isSecretName(m[2])) { secret = true; break; }
    if (!secret) continue;
    XML_VALUE_ATTR_RE.lastIndex = 0;
    for (let v = XML_VALUE_ATTR_RE.exec(tag); v; v = XML_VALUE_ATTR_RE.exec(tag)) {
      // R4-L1: the quotes stay legible (value="[REDACTED:xml_attr]"); only what is inside them is masked
      let a = v[1].length, b = v[0].length;
      const q = v[0][a];
      if (q === '"' || q === "'") { a++; if (b - a >= 1 && v[0][b - 1] === q) b--; }
      if (b > a) out.push([t.index + v.index + a, t.index + v.index + b, 'xml_attr']);
    }
  }
  // closing tags indexed once (name -> positions): a per-name indexOf rescans the text for every distinct unclosed name
  let closes = null;
  const closeAfter = (name, from) => {
    if (!closes) {
      closes = new Map();
      CLOSE_TAG_RE.lastIndex = 0;
      for (let c = CLOSE_TAG_RE.exec(text); c; c = CLOSE_TAG_RE.exec(text)) { const a = closes.get(c[1]); if (a) a.push(c.index); else closes.set(c[1], [c.index]); }
    }
    const a = closes.get(name);
    if (!a) return -1;
    let lo = 0, hi = a.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid] < from) lo = mid + 1; else hi = mid; }
    return lo < a.length ? a[lo] : -1;
  };
  const lineRest = (s) => {   // from s to the end of its line, trailing blanks off
    let e = lineEnd(text, s); while (e > s && /\s/.test(text[e - 1])) e--;
    return e;
  };
  const content = (m) => {
    const s = m.index + m[0].length;
    // R1-H4: the content runs to the closing tag (multi-line, CDATA, nested "<"); R2-H9: no closing tag = to the END OF THE LINE
    const c = closeAfter(m[1], s);
    if (c >= 0) return c > s ? [s, c] : null;
    const e = lineRest(s);
    if (e > s) return [s, e];
    return lineEnd(text, s) >= text.length ? null : nextValueLine(text, s);      // "<PASSWORD>" then the value on the next line
  };
  const els = spans(text, XML_ELEM_RE, (m) => {
    if (!isSecretName(m[1])) {
      // <property name="password">S</property>, <entry key="password">S</entry>
      if (m[0].endsWith('/>') || !/(?:key|name)\s*=/i.test(m[0])) return null;
      XML_KEYATTR_RE.lastIndex = 0;
      let hit = false;
      for (let k = XML_KEYATTR_RE.exec(m[0]); k; k = XML_KEYATTR_RE.exec(m[0])) if (isSecretName(k[2])) { hit = true; break; }
      if (!hit) return null;
    }
    const c = content(m);
    return c ? [c[0], c[1], 'xml_element'] : null;
  });
  // plist: <key>password</key><string>...</string>; R3-M3: the value runs to ITS closing tag, not to the first "<" inside it
  const plist = spans(text, PLIST_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const s = m.index + m[0].length, c = closeAfter(m[2], s);
    return [s, c >= 0 ? c : lineRest(s), 'xml_element'];
  });
  return out.concat(els, plist);
}

// CU7 / CU22: Markdown tables. Row-wise "| PASSWORD | a | <s> |": everything after a secret-named cell is masked (up to the closing
// "|"; no closing "|" = to the end of the line, CU19). Column-wise: under a secret-named header cell every data cell is masked.
const nextPipe = (body, from) => {   // an escaped \| does not end a cell
  for (let b = body.indexOf('|', from); b >= 0; b = body.indexOf('|', b + 1)) if (b === 0 || body[b - 1] !== '\\') return b;
  return -1;
};
const CELL_NAME_RE = /^[\w. :`*"'()\/-]+$/;
const isSepRow = (row) => {   // only "\s > | : -" and at least one "-" (a manual scan: an overlapping-class regex is quadratic)
  let dash = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === '-') dash = true;
    else if (ch !== '>' && ch !== '|' && ch !== ':' && !/\s/.test(ch)) return false;
  }
  return dash;
};
// cells of a table row: {cells: [[start, end]...], lead (text before the first pipe is a cell), closed, lastPipe}
function tableRow(body) {
  const first = nextPipe(body, 0);
  if (first < 0) return null;
  const pipes = [first];
  for (let b = nextPipe(body, first + 1); b >= 0; b = nextPipe(body, b + 1)) pipes.push(b);
  const lead = !/^[\s>]*$/.test(body.slice(0, first));
  const cells = [];
  if (lead) cells.push([0, first]);
  for (let i = 0; i + 1 < pipes.length; i++) cells.push([pipes[i] + 1, pipes[i + 1]]);
  const lastPipe = pipes[pipes.length - 1];
  const closed = body.slice(lastPipe + 1).trim() === '';
  if (!closed) cells.push([lastPipe + 1, body.length]);
  return { cells, lead, closed, lastPipe, pipes: pipes.length };
}
function tableRanges(text) {
  if (!text.includes('|')) return [];
  const lines = text.split('\n');
  const out = [];
  let cols = null, base = 0;
  const keyCell = (body, r, i) => {
    const [cs, ce] = r.cells[i];
    const cell = body.slice(cs, ce).trim();
    if (cell.length === 0 || cell.length > 80 || !isSecretName(cell)) return false;
    return r.lead && i === 0 ? /^[\w.-]+$/.test(cell) && r.pipes >= 2 : CELL_NAME_RE.test(cell);
  };
  for (let li = 0; li < lines.length; base += lines[li].length + 1, li++) {
    const line = lines[li];
    const body = line.endsWith('\r') ? line.slice(0, -1) : line;
    const r = tableRow(body);
    if (!r) { cols = null; continue; }
    if (isSepRow(body)) continue;
    const isHeader = li + 1 < lines.length && isSepRow(lines[li + 1]) && lines[li + 1].includes('|');
    const edits = [];                                            // [start, end] cell ranges (inside the row) to mask
    if (isHeader) {
      cols = [];
      for (let i = 0; i < r.cells.length; i++) if (keyCell(body, r, i)) cols.push(i);
    } else {
      if (cols) for (const i of cols) {   // cols is ascending: stop at the row's cell count, so a row costs O(its cells), not O(header columns) (R4-H3)
        if (i >= r.cells.length) break;
        if (body.slice(r.cells[i][0], r.cells[i][1]).trim() !== '') edits.push(r.cells[i]);
      }
      if (!edits.length) {
        for (let i = 0; i < r.cells.length; i++) {
          if (!keyCell(body, r, i)) continue;
          const st = r.cells[i][1] + 1, en = r.closed ? r.lastPipe : body.length;
          if (st < en && body.slice(st, en).trim() !== '') edits.push([st, en]);
          break;
        }
      }
    }
    for (let [st, en] of edits) {
      while (st < en && /\s/.test(body[st])) st++;
      while (en > st && /\s/.test(body[en - 1])) en--;
      if (en > st) out.push([base + st, base + en, 'table_cell']);
    }
  }
  return out;
}

// CU2 / CU11: "mytool --password <s>" (flag with a space, value = next token) and "curl -u user:<s>" (the part after the colon).
const SECRET_FLAG_RE = /(?<![\w-])--?([A-Za-z][\w-]{0,60})[^\S\r\n]+(?=[^\s-]|-[^\s-])/g;
const CURL_USER_RE = /(?<![\w-])(?:-[A-Za-z]{0,8}u(?:[^\S\r\n]+(?:\\[^\S\r\n]*\r?\n\s*)?|=)?|--(?:proxy-)?user(?:[^\S\r\n]+(?:\\[^\S\r\n]*\r?\n\s*)?|=))(["']?)[^\s:"']{0,128}:(?=\S)/g;
const TOKEN_RE = /\S+/y;
function closeQuote(text, from, q, le) {   // backslash escapes honoured, as in valueSpan0; -1 = unclosed on this line
  for (let p = from; p < le; p += text[p] === '\\' ? 2 : 1) if (text[p] === q) return p;
  return -1;
}
function tokenSpan(text, s, quote) {
  const le = lineEnd(text, s);
  let e;
  if (quote) { const c = closeQuote(text, s, quote, le); e = c >= 0 ? c : le; }
  else if (text[s] === '"' || text[s] === "'") { const c = closeQuote(text, s + 1, text[s], le); e = c >= 0 ? c + 1 : le; }
  else { TOKEN_RE.lastIndex = s; const t = TOKEN_RE.exec(text); if (!t) return null; e = extendContinuation(text, s + t[0].length); }
  return [s, e];
}
function flagRanges(text) {
  if (!text.includes('-')) return [];
  const flags = spans(text, SECRET_FLAG_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const sp = tokenSpan(text, m.index + m[0].length, '');
    return sp ? [sp[0], sp[1], 'cli_flag'] : null;
  });
  clearLineEnd();
  const curl = spans(text, CURL_USER_RE, (m) => {
    const sp = tokenSpan(text, m.index + m[0].length, m[1]);
    return sp ? [sp[0], sp[1], 'curl_user'] : null;
  });
  return flags.concat(curl);
}

// Authorization: <scheme> <credential>, also quoted / JSON ("Authorization": "Basic ...") / "=" forms. Basic: the base64 token (R2-M1,
// human decision: a token under 8 chars is masked too, unless it is a plain lowercase word followed by prose, "Basic auth is rejected");
// other schemes: the rest of the value (to the closing quote or line end). "Authorization: Basic" with nothing after it is left as written.
// A key that follows the token ("Basic API_TOKEN=x") is masked by the env/kv passes on their own: the union needs no carry here.
const AUTH_SCHEME_RE = /Authorization["']?[^\S\r\n]*[:=][^\S\r\n]*(["']?)(Basic|Token|ApiKey|Api-Key|Digest|Negotiate|NTLM)[^\S\r\n]+(?=\S)/gi;
const B64_TOKEN_RE = /[A-Za-z0-9+/_.~-]+=*/y;
function authRanges(text) {
  if (!/authorization/i.test(text)) return [];
  return spans(text, AUTH_SCHEME_RE, (m) => {
    const s = m.index + m[0].length;
    const le = lineEnd(text, s);
    if (m[2].toLowerCase() === 'basic') {
      // R5-L1/L2: err toward masking: the whole non-space run is the credential ("user@host:pw", "DOM\user:pw", "admin;pw", a quoted pair),
      // stopping only at the partner of the quote the value sits in (JSON value quote, or the quote around the whole header: curl -H '...').
      const keyQuoted = /^Authorization["']/i.test(m[0]);
      const partner = m[1] || (!keyQuoted && /["'`]/.test(text[m.index - 1] || '') ? text[m.index - 1] : '');
      let end = s;
      // R6-L1: a run that opens with its own quote extends to the closing quote (spaces inside); R6-M1: "\x" pairs are stepped over
      if ((text[s] === '"' || text[s] === "'") && text[s] !== partner) { const c = closeQuote(text, s + 1, text[s], le); if (c >= 0) end = c + 1; }
      while (end < le && !/\s/.test(text[end]) && text[end] !== partner) end += text[end] === '\\' ? 2 : 1;
      if (end > le) end = le;
      if (end === s) return null;
      const nx = text[end], word = text.slice(s, end);
      // "Basic auth is rejected": a short lowercase word followed by whitespace is prose, not a credential (R2-M1 / R4-L3)
      if (word.length < 8 && /^[a-z]+\.?$/.test(word) && end < le && nx !== '\r' && /\s/.test(nx)) return null;
      return [s, end, 'bearer_token'];
    }
    if (m[1]) {
      const c = closeQuote(text, s, m[1], le);   // backslash-aware: a \" inside the value does not close it
      if (c >= 0) { let e = c; while (e > s && /\s/.test(text[e - 1])) e--; return [s, e, 'bearer_token']; }
    }
    const sp = valueSpan(text, s, 1, false);     // unquoted or unclosed: to the end of the line
    return sp ? [sp[0], sp[1], 'bearer_token'] : null;
  });
}

// CU12 / CU13 / CU22 extensions of the env / key=value passes (a trailing "\" continues the value, comment lines before a value, a "#" comment
// after the separator). They are NOT part of the legacy unit: that one stays byte-faithful to 008eea1 (R4-H1/H2) and this pass only ADDS ranges.
function extendedAssignRanges(text) {
  const out = [];
  assignEdits(text, ENV_HEAD_RE, 'env_secret', false, out, valueSpan, true);
  clearLineEnd();
  assignEdits(text, KV_HEAD_RE, 'kv_secret', true, out, valueSpan, true);
  return out;
}
// TASK-279 CU1-CU3: Bearer values the legacy pass leaves readable, taken as their own union pass over the ORIGINAL text so the legacy passes (which run on
// the text the Bearer pass rewrote) read exactly what they read on ab74955. Same match loop as the legacy Bearer pass; only ranges the legacy pass does not take.
function bearerExtRanges(text) {
  const out = [];
  if (!/bearer/i.test(text)) return out;
  const re = /(?:Authorization:[^\S\r\n]*(?:Bearer[^\S\r\n]*)?|Bearer[^\S\r\n]+)[A-Za-z0-9\-._~+/]+=*/gi;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const e = m.index + m[0].length;
    let k = e;
    while (k > m.index && e - k <= 14 && BEARER_CHAR[text.charCodeAt(k - 1)] === 1) k--;
    const word = text.slice(k, e).toLowerCase(), isBearer = /Bearer/i.test(m[0].slice(0, m[0].length - word.length));
    NEXT_WORD_RE.lastIndex = e;
    const nx = NEXT_WORD_RE.exec(text), vs = nx && e + nx[0].length - nx[1].length;
    if (e - k <= 14 && k > m.index && PROSE_WORDS.has(word) && (isBearer ? BEARER_PROSE : AUTH_PROSE).has(word)) {
      if (nx && bearerValueSpan(text, vs)) continue;   // the legacy pass masks this one
      if (nx && /^(?:is|was)$/i.test(nx[1])) {         // CU2: "Bearer token is <credential>" / "was"
        const p = e + nx[0].length; NEXT_WORD_RE.lastIndex = p;
        const n2 = NEXT_WORD_RE.exec(text), vs2 = n2 && p + n2[0].length - n2[1].length, v2 = n2 && bearerValueSpan(text, vs2);
        if (v2 && randomLike(text, vs2, v2)) out.push([m.index, v2, 'bearer_token']);
      } else if (!nx && isBearer) {                    // CU3: "Bearer token" ending its line: a token-like next line is the value
        NEXT_LINE_RE.lastIndex = e;
        const n3 = NEXT_LINE_RE.exec(text), vs3 = n3 && e + n3[0].length - n3[1].length, v3 = n3 && bearerValueSpan(text, vs3);
        if (v3 && randomLike(text, vs3, v3)) out.push([vs3, v3, 'bearer_token']);
      }
      continue;
    }
    // CU1: "Bearer mytoken <credential>" / "Authorization: Bearer invalid <credential>": a token-like word right after a masked scheme token
    if (nx && /Bearer/i.test(m[0])) { const ve = bearerValueSpan(text, vs); if (ve && randomLike(text, vs, ve)) out.push([m.index, ve, 'bearer_token']); }
  }
  return out;
}
// TASK-280: the TASK-279 shapes when the value is followed by a character outside the token class (JSON, HTML, punctuation) or sits behind a JSON-escaped /
// lone-CR / one-blank-line break, "is:" / "was:", a word before is/was, or a bare "Bearer" line. Its own union pass over the ORIGINAL text, so it only ADDS ranges (the
// masked set stays a superset of f69b4a3's by construction). The value is the token-class run (leading wrapper skipped), judged by randomLike; the mask ends at the run.
// Every scan is bounded: a word is 64 chars at most, a gap is whitespace plus at most two breaks, a value run belongs to one head only (no whitespace inside it).
const BEARER_HEAD_RE = /Bearer/gi;
const TAIL_NL_RE = /[^\S\r\n]*(?:(?:\r\n|[\r\n]|\\r\\n|\\[rn])[^\S\r\n]*){1,2}/y;
const TAIL_HS_RE = /[^\S\r\n]+/y;
const TAIL_WORD_RE = /[A-Za-z0-9\-._~+/]{1,65}/y;
const TAIL_ISWAS_RE = /(?:is|was)(?![A-Za-z0-9+/_.~=-])/iy;
const TAIL_VALUE_RE = /[\\"'`(\[<*“‘]{0,2}([A-Za-z0-9+/_.~-]+=*)/y;
const TAIL_STOP = new Uint8Array(65536);   // whitespace (any code unit) and the quote characters end the word of CU12
for (let c = 0; c < 65536; c++) if (/\s/.test(String.fromCharCode(c)) || c === 34 || c === 39 || c === 96) TAIL_STOP[c] = 1;
function tailGap(text, p) {   // [end, crossedABreak] | null
  TAIL_NL_RE.lastIndex = p; let m = TAIL_NL_RE.exec(text);
  if (m) return [p + m[0].length, true];
  TAIL_HS_RE.lastIndex = p; m = TAIL_HS_RE.exec(text);
  return m ? [p + m[0].length, false] : null;
}
function bearerTailRanges(text) {
  const out = [];
  if (!/bearer/i.test(text)) return out;
  BEARER_HEAD_RE.lastIndex = 0;
  for (let h = BEARER_HEAD_RE.exec(text); h; h = BEARER_HEAD_RE.exec(text)) {
    const he = h.index + 6;
    let p, nl = false;
    const g0 = tailGap(text, he);
    if (!g0) continue;
    if (g0[1]) { p = g0[0]; nl = true; }                            // bare "Bearer" ending its line: the value is on the next line
    else {
      TAIL_WORD_RE.lastIndex = g0[0];
      const w = TAIL_WORD_RE.exec(text);
      if (!w || w[0].length > 64) continue;
      p = g0[0] + w[0].length;
      if (text[p] === ':') p++;
      const g1 = tailGap(text, p);
      if (!g1) continue;
      p = g1[0]; nl = g1[1];
      TAIL_ISWAS_RE.lastIndex = p;
      const iw = TAIL_ISWAS_RE.exec(text);
      if (iw) {
        p += iw[0].length;
        if (text[p] === ':') p++;
        const g2 = tailGap(text, p);
        if (!g2) continue;
        p = g2[0]; nl = nl || g2[1];
      }
    }
    TAIL_VALUE_RE.lastIndex = p;
    const v = TAIL_VALUE_RE.exec(text);
    if (!v) continue;
    const vs = p + v[0].length - v[1].length;
    let ve = p + v[0].length;
    if (!randomLike(text, vs, ve)) continue;
    // TASK-280 CU12: once the run looks like a credential the mask goes on to the end of the word (next whitespace, quote, or a literal \n / \r escape): a credential holding a non-token character is not left half readable
    while (ve < text.length && TAIL_STOP[text.charCodeAt(ve)] !== 1 && !(text[ve] === '\\' && (text[ve + 1] === 'n' || text[ve + 1] === 'r'))) ve++;
    while (ve > vs && '.,;:'.includes(text[ve - 1])) ve--;
    out.push([nl ? vs : h.index, ve, 'bearer_token']);
  }
  return out;
}
const FORM_PASSES = [extendedAssignRanges, bearerExtRanges, bearerTailRanges, authRanges, (t) => yamlRanges(t, 'block'), (t) => yamlRanges(t, 'k8s'), k8sInlineRanges, tripleRanges, escapedJsonRanges,
  bracketKeyRanges, xmlRanges, tableRanges, flagRanges];

// ---------------------------------------------------------------------------
// The legacy passes of 008eea1, in their original order, as ONE unit. Each pass works on the text the previous ones left (markers
// included, exactly as 008eea1 did) and returns edits [start, end, label] in that text's coordinates; legacyRanges maps every edit back to
// the character range of the ORIGINAL text it covers, so the union below can be taken over original coordinates.
// ---------------------------------------------------------------------------
const reEdits = (re, label) => (w, edits) => {
  re.lastIndex = 0;
  for (let m = re.exec(w); m; m = re.exec(w)) edits.push([m.index, m.index + m[0].length, label]);
};
const LEGACY_PASSES = [
  // GitHub fine-grained PAT (longer prefix — must come before classic ghp_)
  // Loosened lower bound: `github_pat_` prefix alone is a strong signal; 20+ suffix chars
  reEdits(/github_pat_[A-Za-z0-9_]{20,}/g, 'github_pat'),
  // GitHub classic tokens
  reEdits(/ghp_[A-Za-z0-9]{20,}/g, 'ghp_token'),
  reEdits(/gho_[A-Za-z0-9]{20,}/g, 'gho_token'),
  reEdits(/ghs_[A-Za-z0-9]{20,}/g, 'ghs_token'),
  reEdits(/ghu_[A-Za-z0-9]{20,}/g, 'ghu_token'),
  reEdits(/ghr_[A-Za-z0-9]{20,}/g, 'ghr_token'),
  // TASK-264 R-6: npm, GitLab tokens and JWTs (header.payload.signature, both JSON parts start "eyJ")
  reEdits(/\bnpm_[A-Za-z0-9]{30,}/g, 'npm_token'),
  reEdits(/\bglpat-[A-Za-z0-9_-]{20,}/g, 'gitlab_token'),
  // JWTs are found per run of [A-Za-z0-9_.-] (one scan start per run, no length caps), see jwtEdits.
  (w, edits) => { const re = /[A-Za-z0-9_.-]+/g; for (let m = re.exec(w); m; m = re.exec(w)) jwtEdits(m[0], m.index, edits); },
  // Anthropic API keys (must come before generic sk-)
  reEdits(/sk-ant-[A-Za-z0-9\-_]{10,}/g, 'sk_ant_key'),
  // Modern OpenAI keys: sk-proj-..., sk-svcacct-..., sk-admin-..., and legacy sk-<chars>
  // \b anchor prevents matching the "sk" tail of ordinary words like task-, risk-, disk-, ask-, desk-.
  reEdits(/\bsk-(?:proj|svcacct|admin)?-?[A-Za-z0-9_-]{20,}/g, 'sk_key'),
  // AWS access key IDs (AKIA* and ASIA*)
  reEdits(/(?:AKIA|ASIA)[A-Z0-9]{16}/g, 'aws_akid'),
  // Slack tokens: xoxb- (bot), xoxa- (app), xoxp- (user), xoxr- (refresh), xoxs- (socket); \b: not the suffix of a longer word
  reEdits(/\bxox[baprs]-[A-Za-z0-9_-]{10,}/g, 'slack_token'),
  // Google API keys (AIza prefix + 35 chars)
  reEdits(/AIza[0-9A-Za-z_-]{35}/g, 'google_api_key'),
  // PEM private key blocks — redact through the END marker, or to the end of the text when there is none (see pemEdits).
  pemEdits,
  // URI-userinfo credentials: scheme://user:pass@host. The username is `*` (RFC 3986 allows an empty one: redis://:password@host).
  // Only the credential portion (between "://" and "@") is replaced; scheme and host stay legible for triage.
  (w, edits) => {
    const re = /(\w{1,64}:\/\/)[^/\s:@]*:[^/\s@]+@/gi;
    for (let m = re.exec(w); m; m = re.exec(w)) edits.push([m.index + m[1].length, m.index + m[0].length - 1, 'uri_userinfo']);
  },
  // Bearer / Authorization header values — redact the token value that follows. Byte-faithful to 008eea1 (R5-H1): the CU17 exception for a
  // bare scheme word is taken at union level (legacyRanges), never inside the working text the later legacy passes read.
  (w, edits) => {
    const re = /(?:Authorization:[^\S\r\n]*(?:Bearer[^\S\r\n]*)?|Bearer[^\S\r\n]+)[A-Za-z0-9\-._~+/]+=*/gi;
    for (let m = re.exec(w); m; m = re.exec(w)) {
      const e = m.index + m[0].length;
      let k = e;
      while (k > m.index && e - k <= 14 && BEARER_CHAR[w.charCodeAt(k - 1)] === 1) k--;
      // TASK-265 CU6: prose after "Authorization:" / "bearer" ("Authorization: required ...", "The bearer token was rejected") is not a credential
      if (e - k <= 14 && k > m.index && PROSE_WORDS.has(w.slice(k, e).toLowerCase())) {
        const word = w.slice(k, e).toLowerCase();
        if ((/Bearer/i.test(m[0].slice(0, m[0].length - word.length)) ? BEARER_PROSE : AUTH_PROSE).has(word)) {
          NEXT_WORD_RE.lastIndex = e;   // "Bearer token abc.def.ghi": a credential-looking value follows, so mask it
          const nx = NEXT_WORD_RE.exec(w);
          const ve = nx && bearerValueSpan(w, e + nx[0].length - nx[1].length);
          if (!ve) continue;
          // TASK-278: the credential is AFTER the prose word, so the mask reaches past it. A header glued to a preceding run ("secret123-Authorization: x")
          // takes the run with it only when that whole run was an entropy hit on main (the entropy pass used to mask it); otherwise the mask starts at the header.
          // A later match inside the value goes through this loop and merges (pushEdit).
          let st = m.index, rs = st;
          const floor = edits.length ? edits[edits.length - 1][1] : 0;
          while (rs > floor && ENTROPY_CHAR.test(w[rs - 1])) rs--;
          if (rs < st) {
            let re2 = st; while (re2 < w.length && ENTROPY_CHAR.test(w[re2])) re2++;
            if (re2 - rs >= 32 && entropyVerdict(w.slice(rs, re2))) st = rs;
          }
          pushEdit(edits, st, ve);
          continue;
        }
      }
      pushEdit(edits, m.index, e);
    }
  },
  // TASK-264: env-style names (FOO_TOKEN=, PGPASSWORD=): value masked to end of line / closing quote, see assignEdits / valueSpan.
  (w, edits) => assignEdits(w, ENV_HEAD_RE, 'env_secret', false, edits),
  // TASK-264: "password: hunter2", JSON, AWS-style pairs; key and separator stay legible, the value is masked.
  // Only the exact upper-case shell variable OLDPWD is exempt from the "pwd" key. Last: keyword-independent entropy pass.
  (w, edits) => assignEdits(w, KV_HEAD_RE, 'kv_secret', true, edits),
  entropyEdits,
];

// TASK-278: bearer edits stay ordered and non-overlapping: a match starting inside the previous edit extends it instead of adding a second one.
function pushEdit(edits, st, en) {
  const last = edits[edits.length - 1];
  if (last && st <= last[1]) { if (en > last[1]) last[1] = en; } else edits.push([st, en, 'bearer_token']);
}
// TASK-278: end of the credential value starting at `vs`, or 0 when it is not credential-like: >=10 chars, a letter, and a digit or symbol (so "v2",
// "re-issued", "2026-12-13", "401", "authentication," stay prose). A wrapper pair is taken whole (( ) and * * only when nothing inside is whitespace;
// a quote may hold spaces), then on to the next whitespace; otherwise the value is the whitespace-delimited word minus one trailing . , ; :
const WRAPPERS = [['**', '**', 1], ['\\"', '\\"'], ['`', '`'], ['"', '"'], ["'", "'"], ['\u201c', '\u201d'], ['\u2018', '\u2019'], ['(', ')', 1], ['<', '>'], ['[', ']'], ['*', '*', 1]];
const credLike = (text, len) => len >= 10 && /\p{L}/u.test(text) && /[^\p{L}\s]/u.test(text);
let bcText = null; const bcCache = new Map();   // closer -> {from, idx} (first occurrence at/after from; monotone scans keep this linear) and position -> end of the non-blank run (wordEnd)
function nextCloser(w, c, from) {
  if (bcText !== w) { bcText = w; bcCache.clear(); }
  const h = bcCache.get(c);
  if (h && from >= h.from && (h.idx < 0 || h.idx >= from)) return h.idx;
  const idx = w.indexOf(c, from);
  bcCache.set(c, { from, idx });
  return idx;
}
const isWs = (ch) => /\s/.test(ch);
const ENTROPY_CHAR = /[A-Za-z0-9+/_=-]/;
// End of the non-blank run holding `from`, memoised by position in the closer cache (a position-keyed answer cannot be evicted by another closer kind): linear for any mix of closers.
function wordEnd(w, from) {
  const h = bcCache.get(from);
  if (h !== undefined) return h;
  let e = from; while (e < w.length && !isWs(w[e])) e++;
  bcCache.set(from, e);
  return e;
}
function bearerValueSpan(w, vs) {
  let we = vs; while (we < w.length && !isWs(w[we])) we++;
  for (const [o, c, tight] of WRAPPERS) {
    if (!w.startsWith(o, vs)) continue;
    const ci = nextCloser(w, c, vs + o.length);
    // an apostrophe closes only before a blank / punctuation / the end ("'cause ... don't" is prose, not a quoted value)
    if (ci > vs + o.length && ci < lineEnd(w, vs) && !(tight && we < ci) && !(o === "'" && /\w/.test(w[ci + 1] ?? ''))) {
      const after = ci + c.length;
      let ve = wordEnd(w, after);
      if (ve > after && ',.;:'.includes(w[ve - 1])) ve--;
      if (credLike(w.slice(vs + o.length, Math.min(ci, vs + o.length + 256)), ci - vs - o.length)) return ve;
      if (ve === after) return 0;   // a wrapped plain word ("(optional)", "\"required\"") is prose; glued text after the closer is judged with the word below
    }
    break;
  }
  if (we > vs && ',.;:'.includes(w[we - 1])) we--;
  let ts = vs; for (const [o] of WRAPPERS) if (w.startsWith(o, vs) && o.length < we - vs) { ts = vs + o.length; break; }   // an opener alone is not a symbol
  return credLike(w.slice(ts, Math.min(we, ts + 256)), we - ts) ? we : 0;
}
const NEXT_WORD_RE = /[^\S\r\n]+(\S{1,64})/y;
const NEXT_LINE_RE = /[^\S\r\n]*\r?\n[^\S\r\n]*(\S{1,64})/y;
// TASK-279: "token-like" for a value taken only because of its position (after is/was, on the next line, after a masked scheme token). Human decision: err
// toward masking. The core (wrapper and trailing punctuation stripped, first 256 chars) is one run of base64/hex-ish characters, 10+ long (a "=" only as padding at
// the end, so "status=401" is a pair, not a token), with a letter and a digit, not an ISO date, not a path ("/v1/users/12345678"; a lone leading "/" is base64), not separator-heavy (over 1 in 4)
// (versions, "req-id-1"), and with no all-lowercase word of 6+ letters between separators ("base64url-encoded"). URLs and "file.js:12" fail on ":".
const RANDOM_CORE = /^[A-Za-z0-9+/_.~-]{10,}=*$/;
function randomLike(w, vs, ve) {
  const core = w.slice(vs, Math.min(ve, vs + 257)).replace(/^[\\"'`(\[<*\u201c\u2018]+/, '').replace(/[\\"'`)\]>*\u201d\u2019.,;:]+$/, '');
  if (!RANDOM_CORE.test(core) || !/[A-Za-z]/.test(core) || !/\d/.test(core) || (core[0] === '/' && core.indexOf('/', 1) > 0) || /^\d{4}-\d{2}-\d{2}/.test(core)) return false;
  const seps = core.match(/[-_/.]/g);
  if (seps && (seps.length * 4 >= core.length || /^v?\d+\.\d+\./.test(core) || /(?:^|[-_/.])[a-z]{6,}(?:[-_/.]|$)/.test(core))) return false;
  return true;
}
const BEARER_PROSE = new Set(['token', 'auth', 'header', 'authentication', 'authorization', 'scheme']);
const AUTH_PROSE = new Set(['required', 'missing', 'denied', 'failed', 'invalid', 'rejected', 'header', 'expired', 'none', 'null', 'undefined', 'error', 'optional', 'needed']);
const BEARER_CHAR = new Uint8Array(128);
for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~+/=') BEARER_CHAR[ch.charCodeAt(0)] = 1;
const PROSE_WORDS = new Set([...BEARER_PROSE, ...AUTH_PROSE]);
const BARE_SCHEME_RE = /^Authorization:[^\S\r\n]*(?:Basic|Token|ApiKey|Api-Key|Digest|Negotiate|NTLM)$/i;
function legacyRanges(text) {
  const ranges = [];
  let w = text, lo = null, hi = null;   // lo/hi: the original span each char of w stands for (null = w still is the original)
  for (let pi = 0; pi < LEGACY_PASSES.length; pi++) {
    clearLineEnd();
    const edits = [];
    LEGACY_PASSES[pi](w, edits);
    if (!edits.length) continue;
    const last = pi === LEGACY_PASSES.length - 1;
    let newLen = w.length;
    if (!last) for (const [a, b, l] of edits) newLen += rd(l).length - (b - a);
    const nlo = last ? null : new Int32Array(newLen), nhi = last ? null : new Int32Array(newLen);
    const parts = [];
    let pos = 0, k = 0;
    for (const [a, b, label] of edits) {
      const ol = lo ? lo[a] : a, oh = hi ? hi[b - 1] : b;
      ranges.push([ol, oh, label]);
      if (last) continue;
      for (let i = pos; i < a; i++, k++) { nlo[k] = lo ? lo[i] : i; nhi[k] = hi ? hi[i] : i + 1; }
      const mk = rd(label);
      for (let j = 0; j < mk.length; j++, k++) { nlo[k] = ol; nhi[k] = oh; }
      parts.push(w.slice(pos, a), mk);
      pos = b;
    }
    if (last) break;
    for (let i = pos; i < w.length; i++, k++) { nlo[k] = lo ? lo[i] : i; nhi[k] = hi ? hi[i] : i + 1; }
    parts.push(w.slice(pos));
    w = parts.join('');
    lo = nlo; hi = nhi;
  }
  // CU17: "Authorization: <scheme>" with no credential in the match keeps its scheme word legible; only this one range is dropped, every
  // other legacy range (including one that overlaps it) stays in the union.
  return ranges.filter(([a, b, l]) => l !== 'bearer_token' || !BARE_SCHEME_RE.test(text.slice(a, b)) || !(b >= text.length || /\s/.test(text[b])));
}

/**
 * Replace known secret patterns with [REDACTED:<label>].
 * Returns a scrubbed string. Never mutates the input.
 *
 * The output masks the union of the character ranges every pass marked on the original text (overlaps merged, so a run any pass
 * masks whole stays masked whole; ranges that merely touch stay separate markers).
 *
 * @param {string} text
 * @returns {string}
 */
export function scrubSecrets(text) {
  try {
    const all = legacyRanges(text);
    for (const pass of FORM_PASSES) {
      clearLineEnd();
      for (const r of pass(text)) all.push(r);
    }
    if (!all.length) return text;
    all.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
    let res = '', pos = 0, [cs, ce, cl] = all[0];
    const flush = () => { res += text.slice(pos, cs) + rd(cl); pos = ce; };
    for (let i = 1; i < all.length; i++) {
      const [s, e, l] = all[i];
      if (s < ce) { if (e > ce) ce = e; continue; }
      flush();
      cs = s; ce = e; cl = l;
    }
    flush();
    return res + text.slice(pos);
  } finally { clearLineEnd(); }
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
