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

// PEM private key blocks. TASK-264 (round 11, "err toward masking"): a BEGIN with an END after it is masked through that
// END (no window); a BEGIN with no END after it masks EVERYTHING to the end of the text, whatever the spacing, blanks or
// joining of the body. The END is searched once (no later BEGIN can have an END either) and the scan resumes at it: linear.
function maskPemBlocks(text) {
  const head = /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g;
  const endRe = /-----END (?:[A-Z]+ )*PRIVATE KEY-----/g;
  let res = '';
  let pos = 0;
  let noEnd = false;
  for (let m = head.exec(text); m; m = head.exec(text)) {
    const bodyStart = m.index + m[0].length;
    let end = text.length;
    if (!noEnd) {
      endRe.lastIndex = bodyStart;
      const e = endRe.exec(text);
      if (e) end = e.index + e[0].length; else noEnd = true;
    }
    res += text.slice(pos, m.index) + REDACT_PREFIX + ':pem_private_key]';
    pos = end;
    head.lastIndex = end;
  }
  return pos === 0 && res === '' ? text : res + text.slice(pos);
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
  while (text[e - 1] === '\\') {
    let q = e; while (q < n && text[q] !== '\n' && /\s/.test(text[q])) q++;
    if (q + 1 >= n) break;
    const ls = q + 1;
    let le = text.indexOf('\n', ls); if (le < 0) le = n;
    while (le > ls && /\s/.test(text[le - 1])) le--;
    if (le <= ls) break;
    e = le;
  }
  return [s, e];
}
// First non-blank line after the newline at/after p, through the first non-comment line (a YAML "# comment" between a key and
// its value is masked together with the value; only comment lines follow: just the first one). Returns [start, trimmedEnd] or null.
function nextValueLine(text, p) {
  const n = text.length;
  p = text.indexOf('\n', p);
  if (p < 0) return null;
  let first = -1, last = -1;
  while (p < n) {
    let ls = p + 1; while (ls < n && text[ls] !== '\n' && /\s/.test(text[ls])) ls++;
    if (ls >= n) break;
    if (text[ls] === '\n') { p = ls; continue; }
    let le = text.indexOf('\n', ls); if (le < 0) le = n;
    let t = le; while (t > ls && /\s/.test(text[t - 1])) t--;
    if (first < 0) { first = ls; last = t; }
    if (text[ls] !== '#') return [first, t];
    p = le;
  }
  return first < 0 ? null : [first, last];
}
// End of the line holding index i (index of its "\n", or text.length). The last answer is cached while i stays at or below it,
// so many values on one long line cost one scan instead of one scan per head (R11-M1).
let leText = null, leFrom = 0, leEnd = 0;   // cleared by clearLineEnd() when scrubSecrets returns (R12-L4)
const clearLineEnd = () => { leText = null; leFrom = 0; leEnd = 0; };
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

function maskAssign(text, headRe, label, kv) {
  headRe.lastIndex = 0;
  let res = '';
  let pos = 0;
  for (let h = headRe.exec(text); h; h = headRe.exec(text)) {
    const offset = h.index;
    if (kv && h[0].startsWith('PWD') && text.slice(Math.max(0, offset - 3), offset) === 'OLD' && !/[A-Za-z0-9_]/.test(text[offset - 4] ?? '')) { headRe.lastIndex = offset + 1; continue; }
    const span = valueSpan(text, offset + h[0].length, kv ? 4 : 1, kv);
    if (!span) { headRe.lastIndex = offset + 1; continue; }
    // kv keeps the key and separator legible; env_secret replaces the whole assignment
    res += text.slice(pos, offset) + (kv || text.slice(offset, span[0]).includes('\n') ? text.slice(offset, span[0]) : '') + REDACT_PREFIX + ':' + label + ']';
    pos = span[1];
    headRe.lastIndex = pos;
  }
  return pos === 0 && res === '' ? text : res + text.slice(pos);
}

const KV_HEAD_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|secret[_-]?access[_-]?key|secret[_-]?key|client[_-]?secret|private[_-]?key)["'”’]?[^\S\r\n]*[=:]/gi;
const ENV_HEAD_RE = /\b(?:\w*_(?:TOKEN|SECRET|KEY|PASSWORD|CREDENTIAL|AUTH)|\w*PASSWORD)\s*=/gi;
const maskKv = (text) => maskAssign(text, KV_HEAD_RE, 'kv_secret', true);
const maskEnv = (text) => maskAssign(text, ENV_HEAD_RE, 'env_secret', false);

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
function maskEntropy(text) {
  return text.replace(ENTROPY_RUN, (run, offset) => {
    return entropyVerdict(run) ? REDACT_PREFIX + ':high_entropy]' : run;
  });
}

// ---------------------------------------------------------------------------
// TASK-275: secret-by-key forms the key/value passes never saw (Kubernetes name/value, "--password x", escaped JSON, os.environ[..],
// XML attribute/element, Markdown table, TOML triple quotes, YAML block scalars, curl -u). Every form masks by the secret
// KEY, whatever the value looks like (a 40-hex value is masked too: the git-sha exemption only exists in the bare entropy pass).
// Broken forms (unclosed XML, a table row with no closing "|", a "|" block with no indented lines) mask to the end of the line.
// Each form is one forward pass; none rescans consumed text, so the cost is linear.
// ---------------------------------------------------------------------------
const SECRET_NAME_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|_key|_credential|_auth)/i;
const isSecretName = (name) => name.length <= 100 && SECRET_NAME_RE.test(name);
const rd = (label) => REDACT_PREFIX + ':' + label + ']';

function replaceSpans(text, re, spanOf) {
  re.lastIndex = 0;
  let res = '', pos = 0, any = false;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const sp = spanOf(m);
    if (!sp || sp[1] <= sp[0] || sp[0] < pos) continue;
    res += text.slice(pos, sp[0]) + rd(sp[2]);
    pos = sp[1];
    if (pos > re.lastIndex) re.lastIndex = pos;
    any = true;
  }
  return any ? res + text.slice(pos) : text;
}

// CU1 (Kubernetes "- name: PASSWORD" then "value: <s>") and CU9 (YAML "password: |" / ">-" block scalars), line by line.
const NAME_LINE_RE = /^\s*(?:-\s*)?(?:name|key)\s*:\s*["']?([\w.-]{1,80})["']?\s*$/i;
const VALUE_LINE_RE = /^(\s*(?:-\s*)?value\s*:\s*)(\S.*)$/i;
const BLOCK_LINE_RE = /^(\s*(?:-\s*)?["']?([\w.-]{1,80})["']?\s*:\s*)[|>][+\-\d]*\s*(?:#.*)?$/;
const BLOCK_MARK_RE = /^[|>][+\-\d]*\s*(?:#.*)?$/;
function maskYamlForms(text) {
  if (!text.includes(':')) return text;
  const lines = text.split('\n');
  let pending = false, blk = null, changed = false;
  const endBlock = () => {
    if (blk && !blk.masked) { lines[blk.idx] = blk.prefix + rd('yaml_block') + blk.cr; changed = true; }   // CU19: "|" with nothing indented
    blk = null;
  };
  const lead = (l) => { let k = 0; while (k < l.length && (l[k] === ' ' || l[k] === '\t')) k++; return k; };
  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li];
    const cr = raw.endsWith('\r') ? '\r' : '';
    const line = cr ? raw.slice(0, -1) : raw;
    const trimmed = line.trim();
    if (blk) {
      if (trimmed === '') continue;
      const ind = lead(line);
      if (ind > blk.indent) { lines[li] = line.slice(0, ind) + rd('yaml_block') + cr; blk.masked = true; changed = true; continue; }
      endBlock();
    }
    if (pending) {
      if (trimmed === '' || trimmed[0] === '#') continue;
      pending = false;
      const v = VALUE_LINE_RE.exec(line);
      if (v) {
        if (BLOCK_MARK_RE.test(v[2])) blk = { indent: lead(line), idx: li, prefix: v[1], cr, masked: false };
        else { lines[li] = v[1] + rd('k8s_value') + cr; changed = true; }
        continue;
      }
    }
    const b = BLOCK_LINE_RE.exec(line);
    if (b && isSecretName(b[2])) { blk = { indent: lead(line), idx: li, prefix: b[1], cr, masked: false }; continue; }
    const nm = NAME_LINE_RE.exec(line);
    if (nm && isSecretName(nm[1])) pending = true;
  }
  endBlock();
  return changed ? lines.join('\n') : text;
}

// CU8: TOML / Python triple-quoted value after a secret key, possibly multiline. Unclosed: masked to the end of the text.
const TRIPLE_HEAD_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|_key|_credential|_auth)["']?[^\S\r\n]*=[^\S\r\n]*("""|''')/gi;
function maskTriple(text) {
  if (!text.includes("'''") && !text.includes('"""')) return text;
  const noClose = { '"""': false, "'''": false };
  return replaceSpans(text, TRIPLE_HEAD_RE, (m) => {
    const d = m[1], s = m.index + m[0].length;
    let e = noClose[d] ? -1 : text.indexOf(d, s);
    if (e < 0) { noClose[d] = true; e = text.length; }
    if (e <= s) return null;
    return [s, e, 'toml_block'];
  });
}

// CU3: JSON escaped inside a string: \"password\": \"<s>\"
const ESC_JSON_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|_key|_credential|_auth)\\+["'][^\S\r\n]*:[^\S\r\n]*(\\+["'])?/gi;
const ESC_CLOSE_RE = /\\+["']/g;
const BARE_VALUE_RE = /[^\s,}\]]+/y;
function maskEscapedJson(text) {
  if (!text.includes('\\"') && !text.includes("\\'")) return text;
  return replaceSpans(text, ESC_JSON_RE, (m) => {
    const s = m.index + m[0].length;
    const le = lineEnd(text, s);
    if (m[1]) {
      ESC_CLOSE_RE.lastIndex = s;
      const c = ESC_CLOSE_RE.exec(text);
      return [s, c && c.index < le ? c.index : le, 'json_escaped'];
    }
    BARE_VALUE_RE.lastIndex = s;
    const v = BARE_VALUE_RE.exec(text);
    return v ? [s, s + v[0].length, 'json_escaped'] : null;
  });
}

// CU4: os.environ["PASSWORD"] = "<s>"  /  env['API_TOKEN'] = ...
const BRACKET_KEY_RE = /\[[^\S\r\n]*(["'])([\w.-]{1,80})\1[^\S\r\n]*\][^\S\r\n]*=(?!=)/g;
function maskBracketKeys(text) {
  if (!text.includes('[')) return text;
  return replaceSpans(text, BRACKET_KEY_RE, (m) => {
    if (!isSecretName(m[2])) return null;
    const sp = valueSpan(text, m.index + m[0].length, 1, false);
    return sp ? [sp[0], sp[1], 'env_assign'] : null;
  });
}

// CU5 / CU6: XML. An element or attribute named like a secret masks its content / its sibling value="" attributes.
const XML_TAG_RE = /<[A-Za-z][^<>]*>?/g;
const XML_KEYATTR_RE = /\b(?:key|name)\s*=\s*(["'])([^"'\r\n]{1,80})\1/gi;
const XML_VALUE_ATTR_RE = /(\bvalue\s*=\s*)(?:"[^"\r\n]*"?|'[^'\r\n]*'?|[^\s"'>/]+)/gi;
const XML_ELEM_RE = /<([A-Za-z_][\w.:-]{0,80})(?:\s[^<>\r\n]*)?>/g;
const PLIST_RE = /<key>\s*([\w.-]{1,80})\s*<\/key>\s*<(?:string|data)>/g;
function maskXml(text) {
  if (!text.includes('<')) return text;
  let out = text.replace(XML_TAG_RE, (t) => {
    if (!/(?:key|name)\s*=/i.test(t)) return t;
    XML_KEYATTR_RE.lastIndex = 0;
    let secret = false;
    for (let m = XML_KEYATTR_RE.exec(t); m; m = XML_KEYATTR_RE.exec(t)) if (isSecretName(m[2])) { secret = true; break; }
    return secret ? t.replace(XML_VALUE_ATTR_RE, `$1"${rd('xml_attr')}"`) : t;
  });
  const content = (m) => {
    const s = m.index + m[0].length;
    const lt = out.indexOf('<', s), le = lineEnd(out, s);
    const e = Math.min(lt < 0 ? out.length : lt, le);
    if (e > s && out.slice(s, e).trim() !== '') return [s, e];
    if (e < le || le >= out.length) return null;                 // "<PASSWORD></PASSWORD>" is empty
    const nx = nextValueLine(out, s);                            // "<PASSWORD>" then the value on the next line
    if (!nx) return null;
    const lt2 = out.indexOf('<', nx[0]);
    return [nx[0], lt2 >= 0 && lt2 < nx[1] ? lt2 : nx[1]];
  };
  out = replaceSpans(out, XML_ELEM_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const c = content(m);
    return c ? [c[0], c[1], 'xml_element'] : null;
  });
  return replaceSpans(out, PLIST_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const s = m.index + m[0].length, e = out.indexOf('<', s);
    return [s, e < 0 ? lineEnd(out, s) : e, 'xml_element'];
  });
}

// CU7: Markdown table row "| PASSWORD | <s> |": the cell after a secret-named cell. A row with no closing "|" masks to the end of the line (CU19).
function maskTables(text) {
  if (!text.includes('|')) return text;
  const lines = text.split('\n');
  let changed = false;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    let a = line.indexOf('|');
    if (a < 0 || line.slice(0, a).trim() !== '') continue;
    const cr = line.endsWith('\r') ? '\r' : '';
    const body = cr ? line.slice(0, -1) : line;
    const closed = body.trimEnd().endsWith('|');
    let res = '', pos = 0, cs = a + 1;
    for (;;) {
      const b = body.indexOf('|', cs);
      if (b < 0) break;
      const cell = body.slice(cs, b).trim();
      if (cell.length > 0 && cell.length <= 80 && /^[\w. :`*"'-]+$/.test(cell) && isSecretName(cell)) {
        const c = closed ? body.indexOf('|', b + 1) : -1;
        const end = c < 0 ? body.length : c;
        if (body.slice(b + 1, end).trim() !== '') {
          res += body.slice(pos, b + 1) + ' ' + rd('table_cell') + (c < 0 ? '' : ' ');
          pos = end; changed = true;
          if (c < 0) break;
        }
        cs = c < 0 ? b + 1 : c + 1;
        continue;
      }
      cs = b + 1;
    }
    if (pos > 0) lines[li] = res + body.slice(pos) + cr;
  }
  return changed ? lines.join('\n') : text;
}

// CU2 / CU11: "mytool --password <s>" (flag with a space, value = next token) and "curl -u user:<s>" (the part after the colon).
const SECRET_FLAG_RE = /(?<![\w-])--?([A-Za-z][\w-]{0,60})[^\S\r\n]+(?=[^\s-])/g;
const CURL_USER_RE = /(?<![\w-])(?:-u(?:[^\S\r\n]+|=)?|--(?:proxy-)?user(?:[^\S\r\n]+|=))(["']?)[^\s:"']*:(?=\S)/g;
const TOKEN_RE = /\S+/y;
function tokenSpan(text, s, quote) {
  const le = lineEnd(text, s);
  if (quote) { const c = text.indexOf(quote, s); return [s, c >= 0 && c < le ? c : le]; }
  if (text[s] === '"' || text[s] === "'") { const c = text.indexOf(text[s], s + 1); return [s, c >= 0 && c < le ? c + 1 : le]; }
  TOKEN_RE.lastIndex = s;
  const t = TOKEN_RE.exec(text);
  return t ? [s, s + t[0].length] : null;
}
function maskFlags(text) {
  if (!text.includes('-')) return text;
  const a = replaceSpans(text, SECRET_FLAG_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const sp = tokenSpan(text, m.index + m[0].length, '');
    return sp ? [sp[0], sp[1], 'cli_flag'] : null;
  });
  return replaceSpans(a, CURL_USER_RE, (m) => {
    const sp = tokenSpan(a, m.index + m[0].length, m[1]);
    return sp ? [sp[0], sp[1], 'curl_user'] : null;
  });
}

const maskForms = (text) => maskFlags(maskTables(maskXml(maskBracketKeys(maskEscapedJson(maskTriple(maskYamlForms(text)))))));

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
  // PEM private key blocks — redact through the END marker, or to the end of the text when there is none (see maskPemBlocks).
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
  { re: /(?:Authorization:[^\S\r\n]*(?:Bearer[^\S\r\n]*|Basic[^\S\r\n]+)?|Bearer[^\S\r\n]+)[A-Za-z0-9\-._~+/]+=*/gi, label: 'bearer_token' },
  // Env-var assignment patterns: FOO_TOKEN=value, BAR_SECRET="value",
  // FOO_AUTH=value, bare PASSWORD=value, etc.
  // The whole match is replaced unconditionally; no capture group is needed.
  // TASK-264: env-style names (FOO_TOKEN=, PGPASSWORD=): value masked to end of line / closing quote, see maskAssign.
  { label: 'forms', apply: maskForms },   // TASK-275: key-named forms, before env/kv so a key's own pass sees the already-masked text
  { label: 'env_secret', apply: maskEnv },
  // TASK-264: "password: hunter2", JSON, AWS-style pairs; key and separator stay legible, the value is masked (see maskAssign).
  // Only the exact upper-case shell variable OLDPWD is exempt from the "pwd" key. Last: keyword-independent entropy pass.
  { label: 'kv_secret', apply: maskKv },
  { label: 'high_entropy', apply: maskEntropy },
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
  try {
  for (const { re, label, replace, apply } of SECRET_PATTERNS) {
    if (apply) { out = apply(out); continue; } // a pattern that needs a linear scan the regex engine cannot give
    // Most patterns use non-capturing groups only, so the whole match is
    // replaced unconditionally and no prefix leaks into the output. A pattern
    // may supply its own `replace` function (e.g. to keep a captured scheme
    // legible) — see the uri_userinfo entry above.
    out = out.replace(re, replace ?? `${REDACT_PREFIX}:${label}]`);
  }
  } finally { clearLineEnd(); }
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
