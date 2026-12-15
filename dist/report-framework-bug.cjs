#!/usr/bin/env node

// bin/report-framework-bug.js
var import_node_url = require("node:url");

// src/framework-bug-report.js
var import_node_child_process = require("node:child_process");
var import_node_fs = require("node:fs");
var import_node_path = require("node:path");
var import_node_os = require("node:os");
var REDACT_PREFIX = "[REDACTED";
var rd = (label) => REDACT_PREFIX + ":" + label + "]";
function jwtEdits(run, base, edits) {
  if (!run.includes(".eyJ")) return;
  const segs = run.split(".");
  const off = new Array(segs.length + 1);
  off[0] = 0;
  for (let i = 0; i < segs.length; i++) off[i + 1] = off[i] + segs[i].length + 1;
  for (let i = 0; i < segs.length; ) {
    if (i + 2 < segs.length && segs[i + 1].length >= 11 && segs[i + 1].startsWith("eyJ") && segs[i + 2].length >= 4) {
      const h = segs[i];
      let p = h.indexOf("eyJ");
      while (p >= 0 && h.length - p >= 11 && p > 0 && /[A-Za-z0-9]/.test(h[p - 1])) p = h.indexOf("eyJ", p + 1);
      if (p >= 0 && h.length - p >= 11) {
        edits.push([base + off[i] + p, base + off[i + 2] + segs[i + 2].length, "jwt"]);
        i += 3;
        continue;
      }
    }
    i += 1;
  }
}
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
      if (e) end = e.index + e[0].length;
      else noEnd = true;
    }
    edits.push([m.index, end, "pem_private_key"]);
    head.lastIndex = end;
  }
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
    const nx = nextValueLine(text, p);
    if (nx) {
      e = nx[1];
      found = true;
    }
    if (!found) break;
  }
  return [s, extendContinuation(text, e)];
}
function extendContinuation(text, e) {
  const n = text.length;
  while (text[e - 1] === "\\") {
    let q = e;
    while (q < n && text[q] !== "\n" && /\s/.test(text[q])) q++;
    if (q + 1 >= n) break;
    const ls = q + 1;
    let le = text.indexOf("\n", ls);
    if (le < 0) le = n;
    while (le > ls && /\s/.test(text[le - 1])) le--;
    if (le <= ls) break;
    e = le;
  }
  return e;
}
var nvText = null;
var nvFrom = 0;
var nnText = null;
var nnFrom = 0;
function nextValueLine(text, p) {
  const n = text.length;
  if (text === nnText && p >= nnFrom) return null;
  const pin = p;
  p = text.indexOf("\n", p);
  if (p < 0) {
    if (nnText !== text || pin < nnFrom) {
      nnText = text;
      nnFrom = pin;
    }
    return null;
  }
  const cached = text === nvText && p >= nvFrom;
  const p0 = p;
  let first = -1, last = -1;
  while (p < n) {
    let ls = p + 1;
    while (ls < n && text[ls] !== "\n" && /\s/.test(text[ls])) ls++;
    if (ls >= n) break;
    if (text[ls] === "\n") {
      p = ls;
      continue;
    }
    let le = text.indexOf("\n", ls);
    if (le < 0) le = n;
    let t = le;
    while (t > ls && /\s/.test(text[t - 1])) t--;
    if (first < 0) {
      first = ls;
      last = t;
    }
    if (text[ls] !== "#") return [first, t];
    if (cached) return [first, last];
    p = le;
  }
  if (first >= 0) {
    nvText = text;
    nvFrom = p0;
  } else if (nnText !== text || pin < nnFrom) {
    nnText = text;
    nnFrom = pin;
  }
  return first < 0 ? null : [first, last];
}
var leText = null;
var leFrom = 0;
var leEnd = 0;
var clearLineEnd = () => {
  leText = null;
  leFrom = 0;
  leEnd = 0;
  nvText = null;
  nvFrom = 0;
  bcText = null;
  bcCache.clear();
  nnText = null;
  nnFrom = 0;
  lnText = null;
  lnFrom = 0;
  lwText = null;
  lwFrom = 0;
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
    return nextValueLine(text, i);
  }
  let le = lineEnd(text, i);
  if (text[le - 1] === "\r") le--;
  if (kv && text[i] === "#") {
    const nx = nextValueLine(text, i);
    let te = le;
    while (te > i && /\s/.test(text[te - 1])) te--;
    return [i, nx ? Math.max(nx[1], te) : te];
  }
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
var lnText = null;
var lnFrom = 0;
var lwText = null;
var lwFrom = 0;
function legacyValueSpan(text, i, minLen, kv) {
  const span = legacyValueSpan0(text, i, minLen, kv);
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
    if (text === lwText && q >= lwFrom) break;
    const p0 = p;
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
    if (!found) {
      if (lwText !== text || p0 < lwFrom) {
        lwText = text;
        lwFrom = p0;
      }
      break;
    }
  }
  return [s, e];
}
function legacyValueSpan0(text, i, minLen, kv) {
  const n = text.length;
  const skipH = (p) => {
    while (p < n && text[p] !== "\n" && text[p] !== "\r" && /\s/.test(text[p])) p++;
    return p;
  };
  i = skipH(i);
  if (kv && /[=>:]/.test(text[i] ?? "")) i = skipH(i + 1);
  if (i >= n || text[i] === "\n" || text[i] === "\r") {
    if (text === lnText && i >= lnFrom) return null;
    const i0 = i;
    const none = () => {
      if (lnText !== text || i0 < lnFrom) {
        lnText = text;
        lnFrom = i0;
      }
      return null;
    };
    let p = i;
    for (; ; ) {
      const nl = text.indexOf("\n", p);
      if (nl < 0) return none();
      const ls = skipH(nl + 1);
      if (ls >= n) return none();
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
var EMPTY_VALUES = /* @__PURE__ */ new Set(["undefined", "null", "expired", "none"]);
var NON_CREDENTIAL_HEAD_RE = /^(?:sort|primary|foreign|partition|cache)_key\s*=$/i;
function exemptEnd(text, head, offset, span, kv) {
  const n = span[1] - span[0], c = text.charCodeAt(span[0]) | 32, c0 = text.charCodeAt(span[0]);
  if (n > 160 || c0 < 33) return -1;
  for (let k = offset + head.length; k < span[0]; k++) if (text.charCodeAt(k) === 10 || text.charCodeAt(k) === 13) return -1;
  const h0 = head.charCodeAt(0) | 32;
  if (n < 12 && (c === 117 || c === 110 || c === 101)) {
    const val = text.slice(span[0], span[1]).trim();
    if (EMPTY_VALUES.has(val.replace(/[,;]$/, "").toLowerCase())) return span[1];
  }
  if (kv && h0 === 116 && head.charCodeAt(head.length - 1) === 58 && c >= 97 && c <= 122 && /^token:$/i.test(head) && /Unexpected $/i.test(text.slice(Math.max(0, offset - 11), offset))) {
    const w = /^[a-z_$]{1,30}(?![\w$])[.,;!?)]?/.exec(text.slice(span[0], span[0] + 33));
    if (w) return span[0] + w[0].length;
  }
  if (kv && h0 === 112 && (c0 === 47 || c0 === 92 || text.charCodeAt(span[0] + 1) === 58) && /^(?:pwd|PWD)[^\S\r\n]*[=:]$/.test(head) && /^[^\S\r\n]*(?:export[^\S\r\n]+)?$/.test(text.slice(text.lastIndexOf("\n", offset - 1) + 1, offset))) {
    const val = text.slice(span[0], span[1]).trim();
    if (/^(?:\/|[A-Za-z]:[\\/])[\w.\-/\\~]*$/.test(val) && !val.split(/[\\/]/).some((seg) => /\d/.test(seg) && /[A-Za-z]/.test(seg))) return span[1];
  }
  if (!kv && (c >= 97 && c <= 122 || c === 95) && NON_CREDENTIAL_HEAD_RE.test(head)) {
    const raw = text.slice(span[0], span[1]);
    const w = /^[a-z_][a-z_.-]{0,15}(?![\w.-])(?:&[a-z_]{1,16}=[a-z_]{1,16}(?![\w.-]))*/i.exec(raw);
    if (w && !/[a-z][A-Z]/.test(w[0]) && !/\d/.test(w[0])) return span[0] + w[0].length;
  }
  if (c >= 97 && c <= 122 || c === 95 || c === 36) {
    const val = text.slice(span[0], span[1]).trim();
    if (/^[a-z_$][\w$.]{2,}\(\s*[A-Za-z_$.]+(?:\s*,\s*[A-Za-z_$.]+)*\s*\);?$/.test(val) && !/\d/.test(val) && (val.endsWith(";") || /\b(?:const|let|var)\s+[\w$]*$/.test(text.slice(Math.max(0, offset - 40), offset)))) return span[1];
  }
  return -1;
}
function assignEdits(text, headRe, label, kv, edits, spanOf = legacyValueSpan, tailLook = false) {
  headRe.lastIndex = 0;
  let tailHead = null;
  for (let h = headRe.exec(text); h; h = headRe.exec(text)) {
    const offset = h.index;
    if (kv && h[0].startsWith("PWD") && text.slice(Math.max(0, offset - 3), offset) === "OLD" && !/[A-Za-z0-9_]/.test(text[offset - 4] ?? "")) {
      headRe.lastIndex = offset + 1;
      continue;
    }
    const span = spanOf(text, offset + h[0].length, kv ? 4 : 1, kv);
    if (!span) {
      headRe.lastIndex = offset + 1;
      continue;
    }
    const ex = exemptEnd(text, h[0], offset, span, kv);
    if (ex > 0) {
      let r = Math.min(ex, span[1]);
      while (r < span[1] && /\s/.test(text[r])) r++;
      if (r < span[1]) edits.push([r, span[1], label]);
      headRe.lastIndex = Math.max(span[1], offset + 1);
      continue;
    }
    edits.push([kv || text.slice(offset, span[0]).includes("\n") ? span[0] : offset, span[1], label]);
    const q = span[1] - 1;
    if (tailLook && span[1] - span[0] > 2 && (text[q] === '"' || text[q] === "'") && text[q] === text[span[0]]) {
      tailHead ??= new RegExp("(?:" + headRe.source + ")[^\\S\\r\\n]*$", "i");
      if (tailHead.test(text.slice(Math.max(span[0] + 1, q - 64), q))) {
        const x = (spanOf === valueSpan ? valueSpan0 : spanOf)(text, q, kv ? 4 : 1, kv);
        if (x) edits.push([x[0], x[1], label]);
      }
    }
    headRe.lastIndex = span[1];
  }
}
var KV_HEAD_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|secret[_-]?access[_-]?key|secret[_-]?key|client[_-]?secret|private[_-]?key)["'”’]?[^\S\r\n]*[=:]/gi;
var ENV_HEAD_RE = /\b(?:\w*_(?:TOKEN|SECRET|KEY|PASSWORD|CREDENTIAL|AUTH)|\w*PASSWORD)\s*=/gi;
var ENTROPY_RUN = /[A-Za-z0-9+/_=-]{32,}/g;
function entropyVerdict(run) {
  if (!/[A-Za-z]/.test(run) || !/[0-9]/.test(run)) return false;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(run) || /^[0-9a-f]{40}$/i.test(run)) return false;
  if ((run.match(/[-_/]/g) ?? []).length * 8 > run.length) return false;
  return true;
}
function entropyEdits(text, edits) {
  ENTROPY_RUN.lastIndex = 0;
  for (let m = ENTROPY_RUN.exec(text); m; m = ENTROPY_RUN.exec(text)) {
    if (entropyVerdict(m[0])) edits.push([m.index, m.index + m[0].length, "high_entropy"]);
  }
}
var SECRET_NAME_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|_key|_credential|_auth)/i;
var isSecretName = (name) => name.length <= 100 && SECRET_NAME_RE.test(name);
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
var NAME_LINE_RE = /^\s*(?:-\s*)?["']?(?:name|key)["']?\s*:\s*["']?([\w.-]{1,80})["']?(?:\s*,)?\s*(?:#[^\n]*)?$/i;
var VALUE_LINE_RE = /^(\s*(?:-\s*)?["']?value["']?\s*:\s*)(\S[^\n]*)$/i;
var VALUE_EMPTY_RE = /^\s*(?:-\s*)?["']?value["']?\s*:\s*(?:#[^\n]*)?$/i;
var BLOCK_LINE_RE = /^(\s*(?:-\s*)?["']?([\w.-]{1,80})["']?\s*:\s*(?:![^\s]*\s*)?)[|>][+\-\d]*\s*(?:#[^\n]*)?$/;
var BLOCK_MARK_RE = /^[|>][+\-\d]*\s*(?:#[^\n]*)?$/;
var BLOCK_KEY_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key)["'”’]?[^\S\r\n]*:[^\S\r\n]*/gi;
function blockMarkerAt(line, p) {
  if (line[p] !== "|" && line[p] !== ">") return false;
  p++;
  while (p < line.length && /[+\-\d]/.test(line[p])) p++;
  while (p < line.length && /\s/.test(line[p])) p++;
  return p >= line.length || line[p] === "#";
}
function blockKvPrefix(line) {
  BLOCK_KEY_RE.lastIndex = 0;
  let runFrom = -1, runTo = -1;
  for (let m = BLOCK_KEY_RE.exec(line); m; m = BLOCK_KEY_RE.exec(line)) {
    let p = m.index + m[0].length;
    if (line[p] === "!") {
      if (!(p >= runFrom && p < runTo)) {
        runFrom = p;
        runTo = p;
        while (runTo < line.length && !/\s/.test(line[runTo])) runTo++;
      }
      p = runTo;
      while (p < line.length && /\s/.test(line[p])) p++;
    }
    if (blockMarkerAt(line, p)) return p;
  }
  return -1;
}
function yamlRanges(text, mode) {
  if (!text.includes(":")) return [];
  const out = [], n = text.length;
  let pending = false, maskNext = false, blk = null;
  const endBlock = () => {
    if (blk && !blk.masked) out.push([blk.start, blk.end, "yaml_block"]);
    blk = null;
  };
  const lead = (l) => {
    let k = 0;
    while (k < l.length && (l[k] === " " || l[k] === "	")) k++;
    return k;
  };
  const step = (pos, le) => {
    const ce = le > pos && text[le - 1] === "\r" ? le - 1 : le;
    const line = text.slice(pos, ce);
    const trimmed = line.trim();
    const tEnd = () => pos + line.trimEnd().length;
    if (blk) {
      if (trimmed === "") return;
      const ind = lead(line);
      if (ind > blk.indent) {
        out.push([pos + ind, tEnd(), "yaml_block"]);
        blk.masked = true;
        return;
      }
      endBlock();
    }
    if (mode === "block") {
      const b = BLOCK_LINE_RE.exec(line);
      if (b && isSecretName(b[2])) {
        blk = { indent: lead(line), start: pos + b[1].length, end: tEnd(), masked: false };
        return;
      }
      const k = blockKvPrefix(line);
      if (k >= 0) blk = { indent: lead(line), start: pos + k, end: tEnd(), masked: false };
      return;
    }
    if (maskNext) {
      if (trimmed === "") return;
      maskNext = false;
      if (!BLOCK_MARK_RE.test(trimmed)) {
        out.push([pos + lead(line), tEnd(), "k8s_value"]);
        return;
      }
    }
    if (pending) {
      if (trimmed === "" || trimmed[0] === "#") return;
      pending = false;
      const v = VALUE_LINE_RE.exec(line);
      if (v) {
        if (BLOCK_MARK_RE.test(v[2])) blk = { indent: lead(line), start: pos + v[1].length, end: tEnd(), masked: false };
        else if (!v[2].startsWith("#")) out.push([pos + v[1].length, tEnd(), "k8s_value"]);
        else maskNext = true;
        return;
      }
      if (VALUE_EMPTY_RE.test(line)) {
        maskNext = true;
        return;
      }
    }
    const nm = NAME_LINE_RE.exec(line);
    if (nm && isSecretName(nm[1])) pending = true;
  };
  for (let pos = 0; pos <= n; ) {
    let le = text.indexOf("\n", pos);
    if (le < 0) le = n;
    step(pos, le);
    pos = le + 1;
  }
  endBlock();
  return out;
}
var K8S_INLINE_RE = /["']?(?:name|key)["']?[^\S\r\n]*:[^\S\r\n]*["']?([\w.-]{1,80})["']?[^\S\r\n]*,[^\S\r\n]*["']?value["']?[^\S\r\n]*:[^\S\r\n]*/gi;
function k8sInlineRanges(text) {
  if (!/value/i.test(text)) return [];
  return spans(text, K8S_INLINE_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const sp = valueSpan(text, m.index + m[0].length, 1, false);
    return sp ? [sp[0], sp[1], "k8s_value"] : null;
  });
}
var TRIPLE_HEAD_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|_key|_credential|_auth)["']?[^\S\r\n]*=[^\S\r\n]*("""|''')/gi;
function tripleRanges(text) {
  if (!text.includes("'''") && !text.includes('"""')) return [];
  const noClose = { '"""': false, "'''": false };
  return spans(text, TRIPLE_HEAD_RE, (m) => {
    const d = m[1], s = m.index + m[0].length;
    let e = noClose[d] ? -1 : text.indexOf(d, s);
    if (e < 0) {
      noClose[d] = true;
      e = text.length;
    }
    if (e <= s) return null;
    return [s, e, "toml_block"];
  });
}
var ESC_JSON_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|_key|_credential|_auth)\\+["'][^\S\r\n]*:[^\S\r\n]*(\\+["'])?/gi;
var BARE_VALUE_RE = /[^\s,}\]]+/y;
function escapedJsonRanges(text) {
  if (!text.includes('\\"') && !text.includes("\\'")) return [];
  return spans(text, ESC_JSON_RE, (m) => {
    const s = m.index + m[0].length;
    const le = lineEnd(text, s);
    if (m[1]) {
      const quote = m[1][m[1].length - 1], depth = m[1].length - 1;
      let e = le;
      for (let p = s; p < le; ) {
        if (text[p] !== "\\") {
          p++;
          continue;
        }
        let q = p;
        while (q < le && text[q] === "\\") q++;
        if (q < le && text[q] === quote && q - p === depth) {
          e = p;
          break;
        }
        p = q;
      }
      return [s, e, "json_escaped"];
    }
    BARE_VALUE_RE.lastIndex = s;
    const v = BARE_VALUE_RE.exec(text);
    return v ? [s, s + v[0].length, "json_escaped"] : null;
  });
}
var BRACKET_KEY_RE = /\[[^\S\r\n]*(["'])([\w.-]{1,80})\1[^\S\r\n]*\][^\S\r\n]*=(?!=)/g;
function bracketKeyRanges(text) {
  if (!text.includes("[")) return [];
  return spans(text, BRACKET_KEY_RE, (m) => {
    if (!isSecretName(m[2])) return null;
    const sp = valueSpan(text, m.index + m[0].length, 1, false);
    return sp ? [sp[0], sp[1], "env_assign"] : null;
  });
}
var QV = String.raw`"[^"\r\n]*"|"[^"]*"(?=\s*(?:\/?>|[\w:.-]+\s*=))|"[^"\r\n]*|'[^'\r\n]*'|'[^']*'(?=\s*(?:\/?>|[\w:.-]+\s*=))|'[^'\r\n]*`;
var XML_TAG_RE = new RegExp(String.raw`<[A-Za-z](?:${QV}|[^<>"'])*>?`, "g");
var XML_KEYATTR_RE = /\b(?:key|name)\s*=\s*(["'])([^"'\r\n]{1,80})\1/gi;
var XML_VALUE_ATTR_RE = new RegExp(String.raw`(\bvalue\s*=\s*)(?:${QV}|[^\s"'>/]+)`, "gi");
var XML_ELEM_RE = /<([A-Za-z_][\w.:-]{0,80})(?:\s[^<>\r\n]*)?>/g;
var CLOSE_TAG_RE = /<\/([A-Za-z_][\w.:-]{0,80})/g;
var PLIST_RE = /<key>\s*([\w.-]{1,80})\s*<\/key>\s*<(string|data)>/g;
function xmlRanges(text) {
  if (!text.includes("<")) return [];
  const out = [];
  XML_TAG_RE.lastIndex = 0;
  for (let t = XML_TAG_RE.exec(text); t; t = XML_TAG_RE.exec(text)) {
    const tag = t[0];
    if (!/(?:key|name)\s*=/i.test(tag)) continue;
    XML_KEYATTR_RE.lastIndex = 0;
    let secret = false;
    for (let m = XML_KEYATTR_RE.exec(tag); m; m = XML_KEYATTR_RE.exec(tag)) if (isSecretName(m[2])) {
      secret = true;
      break;
    }
    if (!secret) continue;
    XML_VALUE_ATTR_RE.lastIndex = 0;
    for (let v = XML_VALUE_ATTR_RE.exec(tag); v; v = XML_VALUE_ATTR_RE.exec(tag)) {
      let a = v[1].length, b = v[0].length;
      const q = v[0][a];
      if (q === '"' || q === "'") {
        a++;
        if (b - a >= 1 && v[0][b - 1] === q) b--;
      }
      if (b > a) out.push([t.index + v.index + a, t.index + v.index + b, "xml_attr"]);
    }
  }
  let closes = null;
  const closeAfter = (name, from) => {
    if (!closes) {
      closes = /* @__PURE__ */ new Map();
      CLOSE_TAG_RE.lastIndex = 0;
      for (let c = CLOSE_TAG_RE.exec(text); c; c = CLOSE_TAG_RE.exec(text)) {
        const a2 = closes.get(c[1]);
        if (a2) a2.push(c.index);
        else closes.set(c[1], [c.index]);
      }
    }
    const a = closes.get(name);
    if (!a) return -1;
    let lo = 0, hi = a.length;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (a[mid] < from) lo = mid + 1;
      else hi = mid;
    }
    return lo < a.length ? a[lo] : -1;
  };
  const lineRest = (s) => {
    let e = lineEnd(text, s);
    while (e > s && /\s/.test(text[e - 1])) e--;
    return e;
  };
  const content = (m) => {
    const s = m.index + m[0].length;
    const c = closeAfter(m[1], s);
    if (c >= 0) return c > s ? [s, c] : null;
    const e = lineRest(s);
    if (e > s) return [s, e];
    return lineEnd(text, s) >= text.length ? null : nextValueLine(text, s);
  };
  const els = spans(text, XML_ELEM_RE, (m) => {
    if (!isSecretName(m[1])) {
      if (m[0].endsWith("/>") || !/(?:key|name)\s*=/i.test(m[0])) return null;
      XML_KEYATTR_RE.lastIndex = 0;
      let hit = false;
      for (let k = XML_KEYATTR_RE.exec(m[0]); k; k = XML_KEYATTR_RE.exec(m[0])) if (isSecretName(k[2])) {
        hit = true;
        break;
      }
      if (!hit) return null;
    }
    const c = content(m);
    return c ? [c[0], c[1], "xml_element"] : null;
  });
  const plist = spans(text, PLIST_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const s = m.index + m[0].length, c = closeAfter(m[2], s);
    return [s, c >= 0 ? c : lineRest(s), "xml_element"];
  });
  return out.concat(els, plist);
}
var nextPipe = (body, from) => {
  for (let b = body.indexOf("|", from); b >= 0; b = body.indexOf("|", b + 1)) if (b === 0 || body[b - 1] !== "\\") return b;
  return -1;
};
var CELL_NAME_RE = /^[\w. :`*"'()\/-]+$/;
var isSepRow = (row) => {
  let dash = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === "-") dash = true;
    else if (ch !== ">" && ch !== "|" && ch !== ":" && !/\s/.test(ch)) return false;
  }
  return dash;
};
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
  const closed = body.slice(lastPipe + 1).trim() === "";
  if (!closed) cells.push([lastPipe + 1, body.length]);
  return { cells, lead, closed, lastPipe, pipes: pipes.length };
}
function tableRanges(text) {
  if (!text.includes("|")) return [];
  const lines = text.split("\n");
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
    const body = line.endsWith("\r") ? line.slice(0, -1) : line;
    const r = tableRow(body);
    if (!r) {
      cols = null;
      continue;
    }
    if (isSepRow(body)) continue;
    const isHeader = li + 1 < lines.length && isSepRow(lines[li + 1]) && lines[li + 1].includes("|");
    const edits = [];
    if (isHeader) {
      cols = [];
      for (let i = 0; i < r.cells.length; i++) if (keyCell(body, r, i)) cols.push(i);
    } else {
      if (cols) for (const i of cols) {
        if (i >= r.cells.length) break;
        if (body.slice(r.cells[i][0], r.cells[i][1]).trim() !== "") edits.push(r.cells[i]);
      }
      if (!edits.length) {
        for (let i = 0; i < r.cells.length; i++) {
          if (!keyCell(body, r, i)) continue;
          const st = r.cells[i][1] + 1, en = r.closed ? r.lastPipe : body.length;
          if (st < en && body.slice(st, en).trim() !== "") edits.push([st, en]);
          break;
        }
      }
    }
    for (let [st, en] of edits) {
      while (st < en && /\s/.test(body[st])) st++;
      while (en > st && /\s/.test(body[en - 1])) en--;
      if (en > st) out.push([base + st, base + en, "table_cell"]);
    }
  }
  return out;
}
var SECRET_FLAG_RE = /(?<![\w-])--?([A-Za-z][\w-]{0,60})[^\S\r\n]+(?=[^\s-]|-[^\s-])/g;
var CURL_USER_RE = /(?<![\w-])(?:-[A-Za-z]{0,8}u(?:[^\S\r\n]+(?:\\[^\S\r\n]*\r?\n\s*)?|=)?|--(?:proxy-)?user(?:[^\S\r\n]+(?:\\[^\S\r\n]*\r?\n\s*)?|=))(["']?)[^\s:"']{0,128}:(?=\S)/g;
var TOKEN_RE = /\S+/y;
function closeQuote(text, from, q, le) {
  for (let p = from; p < le; p += text[p] === "\\" ? 2 : 1) if (text[p] === q) return p;
  return -1;
}
function tokenSpan(text, s, quote) {
  const le = lineEnd(text, s);
  let e;
  if (quote) {
    const c = closeQuote(text, s, quote, le);
    e = c >= 0 ? c : le;
  } else if (text[s] === '"' || text[s] === "'") {
    const c = closeQuote(text, s + 1, text[s], le);
    e = c >= 0 ? c + 1 : le;
  } else {
    TOKEN_RE.lastIndex = s;
    const t = TOKEN_RE.exec(text);
    if (!t) return null;
    e = extendContinuation(text, s + t[0].length);
  }
  return [s, e];
}
function flagRanges(text) {
  if (!text.includes("-")) return [];
  const flags = spans(text, SECRET_FLAG_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const sp = tokenSpan(text, m.index + m[0].length, "");
    return sp ? [sp[0], sp[1], "cli_flag"] : null;
  });
  clearLineEnd();
  const curl = spans(text, CURL_USER_RE, (m) => {
    const sp = tokenSpan(text, m.index + m[0].length, m[1]);
    return sp ? [sp[0], sp[1], "curl_user"] : null;
  });
  return flags.concat(curl);
}
var AUTH_SCHEME_RE = /Authorization["']?[^\S\r\n]*[:=][^\S\r\n]*(["']?)(Basic|Token|ApiKey|Api-Key|Digest|Negotiate|NTLM)[^\S\r\n]+(?=\S)/gi;
function authRanges(text) {
  if (!/authorization/i.test(text)) return [];
  return spans(text, AUTH_SCHEME_RE, (m) => {
    const s = m.index + m[0].length;
    const le = lineEnd(text, s);
    if (m[2].toLowerCase() === "basic") {
      const keyQuoted = /^Authorization["']/i.test(m[0]);
      const partner = m[1] || (!keyQuoted && /["'`]/.test(text[m.index - 1] || "") ? text[m.index - 1] : "");
      let end = s;
      if ((text[s] === '"' || text[s] === "'") && text[s] !== partner) {
        const c = closeQuote(text, s + 1, text[s], le);
        if (c >= 0) end = c + 1;
      }
      while (end < le && !/\s/.test(text[end]) && text[end] !== partner) end += text[end] === "\\" ? 2 : 1;
      if (end > le) end = le;
      if (end === s) return null;
      const nx = text[end], word = text.slice(s, end);
      if (word.length < 8 && /^[a-z]+\.?$/.test(word) && end < le && nx !== "\r" && /\s/.test(nx)) return null;
      return [s, end, "bearer_token"];
    }
    if (m[1]) {
      const c = closeQuote(text, s, m[1], le);
      if (c >= 0) {
        let e = c;
        while (e > s && /\s/.test(text[e - 1])) e--;
        return [s, e, "bearer_token"];
      }
    }
    const sp = valueSpan(text, s, 1, false);
    return sp ? [sp[0], sp[1], "bearer_token"] : null;
  });
}
function extendedAssignRanges(text) {
  const out = [];
  assignEdits(text, ENV_HEAD_RE, "env_secret", false, out, valueSpan, true);
  clearLineEnd();
  assignEdits(text, KV_HEAD_RE, "kv_secret", true, out, valueSpan, true);
  return out;
}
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
      if (nx && bearerValueSpan(text, vs)) continue;
      if (nx && /^(?:is|was)$/i.test(nx[1])) {
        const p = e + nx[0].length;
        NEXT_WORD_RE.lastIndex = p;
        const n2 = NEXT_WORD_RE.exec(text), vs2 = n2 && p + n2[0].length - n2[1].length, v2 = n2 && bearerValueSpan(text, vs2);
        if (v2 && randomLike(text, vs2, v2)) out.push([m.index, v2, "bearer_token"]);
      } else if (!nx && isBearer) {
        NEXT_LINE_RE.lastIndex = e;
        const n3 = NEXT_LINE_RE.exec(text), vs3 = n3 && e + n3[0].length - n3[1].length, v3 = n3 && bearerValueSpan(text, vs3);
        if (v3 && randomLike(text, vs3, v3)) out.push([vs3, v3, "bearer_token"]);
      }
      continue;
    }
    if (nx && /Bearer/i.test(m[0])) {
      const ve = bearerValueSpan(text, vs);
      if (ve && randomLike(text, vs, ve)) out.push([m.index, ve, "bearer_token"]);
    }
  }
  return out;
}
var BEARER_HEAD_RE = /Bearer/gi;
var TAIL_NL_RE = /[^\S\r\n]*(?:(?:\r\n|[\r\n]|\\r\\n|\\[rn])[^\S\r\n]*){1,2}/y;
var TAIL_HS_RE = /[^\S\r\n]+/y;
var TAIL_WORD_RE = /[A-Za-z0-9\-._~+/]{1,65}/y;
var TAIL_ISWAS_RE = /(?:is|was)(?![A-Za-z0-9+/_.~=-])/iy;
var TAIL_VALUE_RE = /[\\"'`(\[<*“‘]{0,2}([A-Za-z0-9+/_.~-]+=*)/y;
var TAIL_STOP = new Uint8Array(65536);
for (let c = 0; c < 65536; c++) if (/\s/.test(String.fromCharCode(c)) || c === 34 || c === 39 || c === 96) TAIL_STOP[c] = 1;
function tailGap(text, p) {
  TAIL_NL_RE.lastIndex = p;
  let m = TAIL_NL_RE.exec(text);
  if (m) return [p + m[0].length, true];
  TAIL_HS_RE.lastIndex = p;
  m = TAIL_HS_RE.exec(text);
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
    if (g0[1]) {
      p = g0[0];
      nl = true;
    } else {
      TAIL_WORD_RE.lastIndex = g0[0];
      const w = TAIL_WORD_RE.exec(text);
      if (!w || w[0].length > 64) continue;
      p = g0[0] + w[0].length;
      if (text[p] === ":") p++;
      const g1 = tailGap(text, p);
      if (!g1) continue;
      p = g1[0];
      nl = g1[1];
      TAIL_ISWAS_RE.lastIndex = p;
      const iw = TAIL_ISWAS_RE.exec(text);
      if (iw) {
        p += iw[0].length;
        if (text[p] === ":") p++;
        const g2 = tailGap(text, p);
        if (!g2) continue;
        p = g2[0];
        nl = nl || g2[1];
      }
    }
    TAIL_VALUE_RE.lastIndex = p;
    const v = TAIL_VALUE_RE.exec(text);
    if (!v) continue;
    const vs = p + v[0].length - v[1].length;
    let ve = p + v[0].length;
    if (!randomLike(text, vs, ve)) continue;
    while (ve < text.length && TAIL_STOP[text.charCodeAt(ve)] !== 1 && !(text[ve] === "\\" && (text[ve + 1] === "n" || text[ve + 1] === "r"))) ve++;
    while (ve > vs && ".,;:".includes(text[ve - 1])) ve--;
    out.push([nl ? vs : h.index, ve, "bearer_token"]);
  }
  return out;
}
var FORM_PASSES = [
  extendedAssignRanges,
  bearerExtRanges,
  bearerTailRanges,
  authRanges,
  (t) => yamlRanges(t, "block"),
  (t) => yamlRanges(t, "k8s"),
  k8sInlineRanges,
  tripleRanges,
  escapedJsonRanges,
  bracketKeyRanges,
  xmlRanges,
  tableRanges,
  flagRanges
];
var reEdits = (re, label) => (w, edits) => {
  re.lastIndex = 0;
  for (let m = re.exec(w); m; m = re.exec(w)) edits.push([m.index, m.index + m[0].length, label]);
};
var LEGACY_PASSES = [
  // GitHub fine-grained PAT (longer prefix — must come before classic ghp_)
  // Loosened lower bound: `github_pat_` prefix alone is a strong signal; 20+ suffix chars
  reEdits(/github_pat_[A-Za-z0-9_]{20,}/g, "github_pat"),
  // GitHub classic tokens
  reEdits(/ghp_[A-Za-z0-9]{20,}/g, "ghp_token"),
  reEdits(/gho_[A-Za-z0-9]{20,}/g, "gho_token"),
  reEdits(/ghs_[A-Za-z0-9]{20,}/g, "ghs_token"),
  reEdits(/ghu_[A-Za-z0-9]{20,}/g, "ghu_token"),
  reEdits(/ghr_[A-Za-z0-9]{20,}/g, "ghr_token"),
  // TASK-264 R-6: npm, GitLab tokens and JWTs (header.payload.signature, both JSON parts start "eyJ")
  reEdits(/\bnpm_[A-Za-z0-9]{30,}/g, "npm_token"),
  reEdits(/\bglpat-[A-Za-z0-9_-]{20,}/g, "gitlab_token"),
  // JWTs are found per run of [A-Za-z0-9_.-] (one scan start per run, no length caps), see jwtEdits.
  (w, edits) => {
    const re = /[A-Za-z0-9_.-]+/g;
    for (let m = re.exec(w); m; m = re.exec(w)) jwtEdits(m[0], m.index, edits);
  },
  // Anthropic API keys (must come before generic sk-)
  reEdits(/sk-ant-[A-Za-z0-9\-_]{10,}/g, "sk_ant_key"),
  // Modern OpenAI keys: sk-proj-..., sk-svcacct-..., sk-admin-..., and legacy sk-<chars>
  // \b anchor prevents matching the "sk" tail of ordinary words like task-, risk-, disk-, ask-, desk-.
  reEdits(/\bsk-(?:proj|svcacct|admin)?-?[A-Za-z0-9_-]{20,}/g, "sk_key"),
  // AWS access key IDs (AKIA* and ASIA*)
  reEdits(/(?:AKIA|ASIA)[A-Z0-9]{16}/g, "aws_akid"),
  // Slack tokens: xoxb- (bot), xoxa- (app), xoxp- (user), xoxr- (refresh), xoxs- (socket); \b: not the suffix of a longer word
  reEdits(/\bxox[baprs]-[A-Za-z0-9_-]{10,}/g, "slack_token"),
  // Google API keys (AIza prefix + 35 chars)
  reEdits(/AIza[0-9A-Za-z_-]{35}/g, "google_api_key"),
  // PEM private key blocks — redact through the END marker, or to the end of the text when there is none (see pemEdits).
  pemEdits,
  // URI-userinfo credentials: scheme://user:pass@host. The username is `*` (RFC 3986 allows an empty one: redis://:password@host).
  // Only the credential portion (between "://" and "@") is replaced; scheme and host stay legible for triage.
  (w, edits) => {
    const re = /(\w{1,64}:\/\/)[^/\s:@]*:[^/\s@]+@/gi;
    for (let m = re.exec(w); m; m = re.exec(w)) edits.push([m.index + m[1].length, m.index + m[0].length - 1, "uri_userinfo"]);
  },
  // Bearer / Authorization header values — redact the token value that follows. Byte-faithful to 008eea1 (R5-H1): the CU17 exception for a
  // bare scheme word is taken at union level (legacyRanges), never inside the working text the later legacy passes read.
  (w, edits) => {
    const re = /(?:Authorization:[^\S\r\n]*(?:Bearer[^\S\r\n]*)?|Bearer[^\S\r\n]+)[A-Za-z0-9\-._~+/]+=*/gi;
    for (let m = re.exec(w); m; m = re.exec(w)) {
      const e = m.index + m[0].length;
      let k = e;
      while (k > m.index && e - k <= 14 && BEARER_CHAR[w.charCodeAt(k - 1)] === 1) k--;
      if (e - k <= 14 && k > m.index && PROSE_WORDS.has(w.slice(k, e).toLowerCase())) {
        const word = w.slice(k, e).toLowerCase();
        if ((/Bearer/i.test(m[0].slice(0, m[0].length - word.length)) ? BEARER_PROSE : AUTH_PROSE).has(word)) {
          NEXT_WORD_RE.lastIndex = e;
          const nx = NEXT_WORD_RE.exec(w);
          const ve = nx && bearerValueSpan(w, e + nx[0].length - nx[1].length);
          if (!ve) continue;
          let st = m.index, rs = st;
          const floor = edits.length ? edits[edits.length - 1][1] : 0;
          while (rs > floor && ENTROPY_CHAR.test(w[rs - 1])) rs--;
          if (rs < st) {
            let re2 = st;
            while (re2 < w.length && ENTROPY_CHAR.test(w[re2])) re2++;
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
  (w, edits) => assignEdits(w, ENV_HEAD_RE, "env_secret", false, edits),
  // TASK-264: "password: hunter2", JSON, AWS-style pairs; key and separator stay legible, the value is masked.
  // Only the exact upper-case shell variable OLDPWD is exempt from the "pwd" key. Last: keyword-independent entropy pass.
  (w, edits) => assignEdits(w, KV_HEAD_RE, "kv_secret", true, edits),
  entropyEdits
];
function pushEdit(edits, st, en) {
  const last = edits[edits.length - 1];
  if (last && st <= last[1]) {
    if (en > last[1]) last[1] = en;
  } else edits.push([st, en, "bearer_token"]);
}
var WRAPPERS = [["**", "**", 1], ['\\"', '\\"'], ["`", "`"], ['"', '"'], ["'", "'"], ["\u201C", "\u201D"], ["\u2018", "\u2019"], ["(", ")", 1], ["<", ">"], ["[", "]"], ["*", "*", 1]];
var credLike = (text, len) => len >= 10 && new RegExp("\\p{L}", "u").test(text) && /[^\p{L}\s]/u.test(text);
var bcText = null;
var bcCache = /* @__PURE__ */ new Map();
function nextCloser(w, c, from) {
  if (bcText !== w) {
    bcText = w;
    bcCache.clear();
  }
  const h = bcCache.get(c);
  if (h && from >= h.from && (h.idx < 0 || h.idx >= from)) return h.idx;
  const idx = w.indexOf(c, from);
  bcCache.set(c, { from, idx });
  return idx;
}
var isWs = (ch) => /\s/.test(ch);
var ENTROPY_CHAR = /[A-Za-z0-9+/_=-]/;
function wordEnd(w, from) {
  const h = bcCache.get(from);
  if (h !== void 0) return h;
  let e = from;
  while (e < w.length && !isWs(w[e])) e++;
  bcCache.set(from, e);
  return e;
}
function bearerValueSpan(w, vs) {
  let we = vs;
  while (we < w.length && !isWs(w[we])) we++;
  for (const [o, c, tight] of WRAPPERS) {
    if (!w.startsWith(o, vs)) continue;
    const ci = nextCloser(w, c, vs + o.length);
    if (ci > vs + o.length && ci < lineEnd(w, vs) && !(tight && we < ci) && !(o === "'" && /\w/.test(w[ci + 1] ?? ""))) {
      const after = ci + c.length;
      let ve = wordEnd(w, after);
      if (ve > after && ",.;:".includes(w[ve - 1])) ve--;
      if (credLike(w.slice(vs + o.length, Math.min(ci, vs + o.length + 256)), ci - vs - o.length)) return ve;
      if (ve === after) return 0;
    }
    break;
  }
  if (we > vs && ",.;:".includes(w[we - 1])) we--;
  let ts = vs;
  for (const [o] of WRAPPERS) if (w.startsWith(o, vs) && o.length < we - vs) {
    ts = vs + o.length;
    break;
  }
  return credLike(w.slice(ts, Math.min(we, ts + 256)), we - ts) ? we : 0;
}
var NEXT_WORD_RE = /[^\S\r\n]+(\S{1,64})/y;
var NEXT_LINE_RE = /[^\S\r\n]*\r?\n[^\S\r\n]*(\S{1,64})/y;
var RANDOM_CORE = /^[A-Za-z0-9+/_.~-]{10,}=*$/;
function randomLike(w, vs, ve) {
  const core = w.slice(vs, Math.min(ve, vs + 257)).replace(/^[\\"'`(\[<*\u201c\u2018]+/, "").replace(/[\\"'`)\]>*\u201d\u2019.,;:]+$/, "");
  if (!RANDOM_CORE.test(core) || !/[A-Za-z]/.test(core) || !/\d/.test(core) || core[0] === "/" && core.indexOf("/", 1) > 0 || /^\d{4}-\d{2}-\d{2}/.test(core)) return false;
  const seps = core.match(/[-_/.]/g);
  if (seps && (seps.length * 4 >= core.length || /^v?\d+\.\d+\./.test(core) || /(?:^|[-_/.])[a-z]{6,}(?:[-_/.]|$)/.test(core))) return false;
  return true;
}
var BEARER_PROSE = /* @__PURE__ */ new Set(["token", "auth", "header", "authentication", "authorization", "scheme"]);
var AUTH_PROSE = /* @__PURE__ */ new Set(["required", "missing", "denied", "failed", "invalid", "rejected", "header", "expired", "none", "null", "undefined", "error", "optional", "needed"]);
var BEARER_CHAR = new Uint8Array(128);
for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~+/=") BEARER_CHAR[ch.charCodeAt(0)] = 1;
var PROSE_WORDS = /* @__PURE__ */ new Set([...BEARER_PROSE, ...AUTH_PROSE]);
var BARE_SCHEME_RE = /^Authorization:[^\S\r\n]*(?:Basic|Token|ApiKey|Api-Key|Digest|Negotiate|NTLM)$/i;
function legacyRanges(text) {
  const ranges = [];
  let w = text, lo = null, hi = null;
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
      for (let i = pos; i < a; i++, k++) {
        nlo[k] = lo ? lo[i] : i;
        nhi[k] = hi ? hi[i] : i + 1;
      }
      const mk = rd(label);
      for (let j = 0; j < mk.length; j++, k++) {
        nlo[k] = ol;
        nhi[k] = oh;
      }
      parts.push(w.slice(pos, a), mk);
      pos = b;
    }
    if (last) break;
    for (let i = pos; i < w.length; i++, k++) {
      nlo[k] = lo ? lo[i] : i;
      nhi[k] = hi ? hi[i] : i + 1;
    }
    parts.push(w.slice(pos));
    w = parts.join("");
    lo = nlo;
    hi = nhi;
  }
  return ranges.filter(([a, b, l]) => l !== "bearer_token" || !BARE_SCHEME_RE.test(text.slice(a, b)) || !(b >= text.length || /\s/.test(text[b])));
}
function scrubSecrets(text) {
  try {
    const all = legacyRanges(text);
    for (const pass of FORM_PASSES) {
      clearLineEnd();
      for (const r of pass(text)) all.push(r);
    }
    if (!all.length) return text;
    all.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
    let res = "", pos = 0, [cs, ce, cl] = all[0];
    const flush = () => {
      res += text.slice(pos, cs) + rd(cl);
      pos = ce;
    };
    for (let i = 1; i < all.length; i++) {
      const [s, e, l] = all[i];
      if (s < ce) {
        if (e > ce) ce = e;
        continue;
      }
      flush();
      cs = s;
      ce = e;
      cl = l;
    }
    flush();
    return res + text.slice(pos);
  } finally {
    clearLineEnd();
  }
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
