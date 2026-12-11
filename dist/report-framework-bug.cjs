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
function nextValueLine(text, p) {
  const n = text.length;
  p = text.indexOf("\n", p);
  if (p < 0) return null;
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
var SECRET_NAME_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|_key|_credential|_auth)/i;
var isSecretName = (name) => name.length <= 100 && SECRET_NAME_RE.test(name);
var rd = (label) => REDACT_PREFIX + ":" + label + "]";
function replaceSpans(text, re, spanOf) {
  re.lastIndex = 0;
  let res = "", pos = 0, any = false;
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
var NAME_LINE_RE = /^\s*(?:-\s*)?["']?(?:name|key)["']?\s*:\s*["']?([\w.-]{1,80})["']?(?:\s*,)?\s*(?:#.*)?$/i;
var VALUE_LINE_RE = /^(\s*(?:-\s*)?["']?value["']?\s*:\s*)(\S.*)$/i;
var VALUE_EMPTY_RE = /^\s*(?:-\s*)?["']?value["']?\s*:\s*(?:#.*)?$/i;
var BLOCK_LINE_RE = /^(\s*(?:-\s*)?["']?([\w.-]{1,80})["']?\s*:\s*(?:![^\s]*\s*)?)[|>][+\-\d]*\s*(?:#.*)?$/;
var BLOCK_KV_RE = /((?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key)["'”’]?[^\S\r\n]*:[^\S\r\n]*(?:![^\s]{0,64}[^\S\r\n]*)?)[|>][+\-\d]*[^\S\r\n]*(?:#.*)?$/i;
var BLOCK_MARK_RE = /^[|>][+\-\d]*\s*(?:#.*)?$/;
function keepKeyTail(trimmed) {
  const d = DANGLING_RE.exec(trimmed);
  if (d) return " " + d[0];
  if (!BARE_KEY_END_RE.test(trimmed)) return "";
  let i = trimmed.length;
  while (i > 0 && !/\s/.test(trimmed[i - 1])) i--;
  return " " + trimmed.slice(i);
}
function maskYamlForms(text, mode) {
  if (!text.includes(":")) return text;
  const lines = text.split("\n");
  let pending = false, maskNext = false, blk = null, changed = false;
  const endBlock = () => {
    if (blk && !blk.masked) {
      lines[blk.idx] = blk.prefix + rd("yaml_block") + blk.tail + blk.cr;
      changed = true;
    }
    blk = null;
  };
  const lead = (l) => {
    let k = 0;
    while (k < l.length && (l[k] === " " || l[k] === "	")) k++;
    return k;
  };
  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li];
    const cr = raw.endsWith("\r") ? "\r" : "";
    const line = cr ? raw.slice(0, -1) : raw;
    const trimmed = line.trim();
    if (blk) {
      if (trimmed === "") continue;
      const ind = lead(line);
      if (ind > blk.indent) {
        lines[li] = line.slice(0, ind) + rd("yaml_block") + keepKeyTail(trimmed) + cr;
        blk.masked = true;
        changed = true;
        continue;
      }
      endBlock();
    }
    if (mode === "block") {
      const b = BLOCK_LINE_RE.exec(line);
      if (b && isSecretName(b[2])) {
        blk = { indent: lead(line), idx: li, prefix: b[1], tail: keepKeyTail(trimmed), cr, masked: false };
        continue;
      }
      const k = BLOCK_KV_RE.exec(line);
      if (k) blk = { indent: lead(line), idx: li, prefix: line.slice(0, k.index + k[1].length), tail: keepKeyTail(trimmed), cr, masked: false };
      continue;
    }
    if (maskNext) {
      if (trimmed === "") continue;
      maskNext = false;
      if (!BLOCK_MARK_RE.test(trimmed)) {
        const ind = lead(line);
        lines[li] = line.slice(0, ind) + rd("k8s_value") + cr;
        changed = true;
        continue;
      }
    }
    if (pending) {
      if (trimmed === "" || trimmed[0] === "#") continue;
      pending = false;
      const v = VALUE_LINE_RE.exec(line);
      if (v) {
        if (BLOCK_MARK_RE.test(v[2])) blk = { indent: lead(line), idx: li, prefix: v[1], tail: keepKeyTail(trimmed), cr, masked: false };
        else if (!v[2].startsWith("#")) {
          lines[li] = v[1] + rd("k8s_value") + cr;
          changed = true;
        } else maskNext = true;
        continue;
      }
      if (VALUE_EMPTY_RE.test(line)) {
        maskNext = true;
        continue;
      }
    }
    const nm = NAME_LINE_RE.exec(line);
    if (nm && isSecretName(nm[1])) pending = true;
  }
  endBlock();
  return changed ? lines.join("\n") : text;
}
var K8S_INLINE_RE = /["']?(?:name|key)["']?[^\S\r\n]*:[^\S\r\n]*["']?([\w.-]{1,80})["']?[^\S\r\n]*,[^\S\r\n]*["']?value["']?[^\S\r\n]*:[^\S\r\n]*/gi;
function maskK8sInline(text) {
  if (!/value/i.test(text)) return text;
  return replaceSpans(text, K8S_INLINE_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const sp = valueSpan(text, m.index + m[0].length, 1, false);
    return sp ? [sp[0], sp[1], "k8s_value"] : null;
  });
}
var maskYamlBlocks = (text) => maskYamlForms(text, "block");
var TRIPLE_HEAD_RE = /(?:pwd|password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|_key|_credential|_auth)["']?[^\S\r\n]*=[^\S\r\n]*("""|''')/gi;
function maskTriple(text) {
  if (!text.includes("'''") && !text.includes('"""')) return text;
  const noClose = { '"""': false, "'''": false };
  return replaceSpans(text, TRIPLE_HEAD_RE, (m) => {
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
function maskEscapedJson(text) {
  if (!text.includes('\\"') && !text.includes("\\'")) return text;
  return replaceSpans(text, ESC_JSON_RE, (m) => {
    const s = m.index + m[0].length;
    const le = lineEnd(text, s);
    if (m[1]) {
      let e = le;
      for (let p = s; p < le; ) {
        if (text[p] !== "\\") {
          p++;
          continue;
        }
        let q = p;
        while (q < le && text[q] === "\\") q++;
        if (q < le && (text[q] === '"' || text[q] === "'") && q - p === m[1].length - 1) {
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
function maskBracketKeys(text) {
  if (!text.includes("[")) return text;
  return replaceSpans(text, BRACKET_KEY_RE, (m) => {
    if (!isSecretName(m[2])) return null;
    const sp = valueSpan(text, m.index + m[0].length, 1, false);
    return sp ? [sp[0], sp[1], "env_assign"] : null;
  });
}
var QV = String.raw`"[^"\r\n]*"|"[^"\r\n]*\r?\n[^"\r\n]*"(?=\s*\/?>)|"[^"\r\n]*|'[^'\r\n]*'|'[^'\r\n]*\r?\n[^'\r\n]*'(?=\s*\/?>)|'[^'\r\n]*`;
var XML_TAG_RE = new RegExp(String.raw`<[A-Za-z](?:${QV}|[^<>"'])*>?`, "g");
var XML_KEYATTR_RE = /\b(?:key|name)\s*=\s*(["'])([^"'\r\n]{1,80})\1/gi;
var XML_VALUE_ATTR_RE = new RegExp(String.raw`(\bvalue\s*=\s*)(?:${QV}|[^\s"'>/]+)`, "gi");
var XML_ELEM_RE = /<([A-Za-z_][\w.:-]{0,80})(?:\s[^<>\r\n]*)?>/g;
var CLOSE_TAG_RE = /<\/([A-Za-z_][\w.:-]{0,80})/g;
var PLIST_RE = /<key>\s*([\w.-]{1,80})\s*<\/key>\s*<(?:string|data)>/g;
function maskXml(text) {
  if (!text.includes("<")) return text;
  let out = text.replace(XML_TAG_RE, (t) => {
    if (!/(?:key|name)\s*=/i.test(t)) return t;
    XML_KEYATTR_RE.lastIndex = 0;
    let secret = false;
    for (let m = XML_KEYATTR_RE.exec(t); m; m = XML_KEYATTR_RE.exec(t)) if (isSecretName(m[2])) {
      secret = true;
      break;
    }
    return secret ? t.replace(XML_VALUE_ATTR_RE, `$1"${rd("xml_attr")}"`) : t;
  });
  let closes = null;
  const closeAfter = (name, from) => {
    if (!closes) {
      closes = /* @__PURE__ */ new Map();
      for (let c = CLOSE_TAG_RE.exec(out); c; c = CLOSE_TAG_RE.exec(out)) {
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
  CLOSE_TAG_RE.lastIndex = 0;
  const content = (m) => {
    const s = m.index + m[0].length;
    const c = closeAfter(m[1], s);
    if (c >= 0) return c > s ? [s, c] : null;
    const le = lineEnd(out, s);
    let e = le;
    while (e > s && /\s/.test(out[e - 1])) e--;
    if (e > s) return [s, e];
    return le >= out.length ? null : nextValueLine(out, s);
  };
  out = replaceSpans(out, XML_ELEM_RE, (m) => {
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
  return replaceSpans(out, PLIST_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const s = m.index + m[0].length, e = out.indexOf("<", s);
    return [s, e < 0 ? lineEnd(out, s) : e, "xml_element"];
  });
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
function maskTables(text) {
  if (!text.includes("|")) return text;
  const lines = text.split("\n");
  let changed = false, cols = null;
  const keyCell = (body, r, i) => {
    const [cs, ce] = r.cells[i];
    const cell = body.slice(cs, ce).trim();
    if (cell.length === 0 || cell.length > 80 || !isSecretName(cell)) return false;
    return r.lead && i === 0 ? /^[\w.-]+$/.test(cell) && r.pipes >= 2 : CELL_NAME_RE.test(cell);
  };
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const cr = line.endsWith("\r") ? "\r" : "";
    const body = cr ? line.slice(0, -1) : line;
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
      if (cols) {
        for (const i of cols) if (i < r.cells.length && body.slice(r.cells[i][0], r.cells[i][1]).trim() !== "") edits.push(r.cells[i]);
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
    if (!edits.length) continue;
    let res = "", pos = 0;
    for (const [st, en] of edits) {
      res += body.slice(pos, st) + " " + rd("table_cell") + (en < body.length ? " " : "");
      pos = en;
    }
    lines[li] = res + body.slice(pos) + cr;
    changed = true;
  }
  return changed ? lines.join("\n") : text;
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
function maskFlags(text) {
  if (!text.includes("-")) return text;
  const a = replaceSpans(text, SECRET_FLAG_RE, (m) => {
    if (!isSecretName(m[1])) return null;
    const sp = tokenSpan(text, m.index + m[0].length, "");
    return sp ? [sp[0], sp[1], "cli_flag"] : null;
  });
  return replaceSpans(a, CURL_USER_RE, (m) => {
    const sp = tokenSpan(a, m.index + m[0].length, m[1]);
    return sp ? [sp[0], sp[1], "curl_user"] : null;
  });
}
var maskForms = (text) => maskFlags(maskTables(maskXml(maskBracketKeys(maskEscapedJson(maskTriple(maskK8sInline(maskYamlForms(text, "k8s"))))))));
var AUTH_SCHEME_RE = /Authorization["']?[^\S\r\n]*[:=][^\S\r\n]*(["']?)(Basic|Token|ApiKey|Api-Key|Digest|Negotiate|NTLM)[^\S\r\n]+(?=\S)/gi;
var B64_TOKEN_RE = /[A-Za-z0-9+/_.~-]+=*/y;
function maskAuthSchemes(text) {
  if (!/authorization/i.test(text)) return text;
  return replaceSpans(text, AUTH_SCHEME_RE, (m) => {
    const s = m.index + m[0].length;
    const le = lineEnd(text, s);
    if (m[2].toLowerCase() === "basic") {
      B64_TOKEN_RE.lastIndex = s;
      const t = B64_TOKEN_RE.exec(text);
      if (!t) return null;
      const e = s + t[0].length, nx = text[e];
      let ce = e;
      while (ce > s && text[ce - 1] === "=") ce--;
      if (isSecretName(text.slice(s, ce))) {
        let q = ce;
        while (q < text.length && /\s/.test(text[q])) q++;
        if (text[q] === ":" || text[q] === "=") return null;
      }
      const atEnd = e >= le || nx === '"' || nx === "'" || nx === "," || nx === "}" || nx === "\r";
      return t[0].length >= 8 || atEnd ? [s, e, "bearer_token"] : null;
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
  // TASK-275 R5/R6: Authorization with a named scheme: scheme stays legible, only a credential after it is masked (see maskAuthSchemes)
  { label: "auth_scheme", apply: maskAuthSchemes },
  // Bearer / Authorization header values — redact the token value that follows.
  // Matches: "Authorization: Bearer <token>", "Authorization: <token>",
  // or standalone "Bearer <token>" lines.
  { re: /(?:Authorization:[^\S\r\n]*(?!(?:Basic|Token|ApiKey|Api-Key|Digest|Negotiate|NTLM)(?:\s|$))(?:Bearer[^\S\r\n]*)?|Bearer[^\S\r\n]+)[A-Za-z0-9\-._~+/]+=*/gi, label: "bearer_token" },
  // Env-var assignment patterns: FOO_TOKEN=value, BAR_SECRET="value",
  // FOO_AUTH=value, bare PASSWORD=value, etc.
  // The whole match is replaced unconditionally; no capture group is needed.
  // TASK-264: env-style names (FOO_TOKEN=, PGPASSWORD=): value masked to end of line / closing quote, see maskAssign.
  { label: "yaml_blocks", apply: maskYamlBlocks },
  // TASK-275: before env/kv (see maskYamlForms)
  { label: "env_secret", apply: maskEnv },
  // TASK-264: "password: hunter2", JSON, AWS-style pairs; key and separator stay legible, the value is masked (see maskAssign).
  // Only the exact upper-case shell variable OLDPWD is exempt from the "pwd" key. Last: keyword-independent entropy pass.
  { label: "kv_secret", apply: maskKv },
  // TASK-275 R1-H1: AFTER env/kv, so everything an earlier version masked (to end of line, through a swallowed key) is still masked first
  { label: "forms", apply: maskForms },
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
