// task-brief (TASK-274): a bounded view of the active ticket for RESUME FIRST step 3, so startup does not
// read a whole ticket file (comments are ~90% of it). READ-ONLY: never writes a ticket, never changes the
// file format. Open-finding detection reuses collectFindingMarkerState (the parser the close guards use).
//
// Contract: the FINAL text is at most BRIEF_MAX_TOKENS (chars/CHARS_PER_TOKEN, the context-budget estimator)
// for any ticket shape. When everything fits, everything is shown complete. Only when it does not, parts are
// shortened in this order of sacrifice (last to first kept): header, open FINDING-HIGHs, acceptance criteria,
// description, newest comments inline, the numbered comment list. Nothing disappears without a visible
// [SHORTENED]/[OMITTED] marker saying how to open it whole. Comment numbers are 1-based array positions.

import { collectFindingMarkerState } from './finding-markers.js';

export const BRIEF_MAX_TOKENS = 4000;
export const CHARS_PER_TOKEN = 2.75; // must equal context-budget.js CHARS_PER_TOKEN (locked by a test; no import: cycle)
export const BRIEF_MAX_CHARS = Math.floor(BRIEF_MAX_TOKENS * CHARS_PER_TOKEN);
export const DEFAULT_INVOKE = 'node bin/init.js';

const HEADER_CAP = 900;
const FINDINGS_CAP = 2400;
const FINDING_EXCERPT_CAP = 450;
const MALFORMED_CAP = 700;
const RESERVE_COMMENTS = 2200; // kept for the comment list + newest comments before description/AC may take the rest
const FIRST_LINE_CAPS = [90, 60, 40, 24];
const SLACK = 60;
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const cut = (s, n) => { // never splits a surrogate pair
  if (s.length <= n) return s;
  let e = Math.max(0, n);
  const c = s.charCodeAt(e - 1);
  if (c >= 0xd800 && c <= 0xdbff) e -= 1;
  return s.slice(0, e);
};
const clip = (s, n) => (s.length > n ? `${cut(s, Math.max(0, n - 3)).trimEnd()}...` : s);
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const firstLine = (s) => String(s ?? '').split(/\r?\n/).find((l) => l.trim()) ?? '';
const tok = (chars) => Math.ceil(chars / CHARS_PER_TOKEN);

function notFound(key, why, where) {
  return `TASK BRIEF: cannot build a brief for ${key}: ${why}${where ? ` (looked in ${where})` : ''}. Nothing is shown (no content is invented).`;
}

export function parseTask(text, key, where) {
  if (text == null) return { error: notFound(key, `tasks/${key}.json was not found`, where) };
  let t;
  try { t = JSON.parse(text); } catch { return { error: notFound(key, `tasks/${key}.json is not valid JSON`, where) }; }
  if (t === null || typeof t !== 'object' || Array.isArray(t)) return { error: notFound(key, `tasks/${key}.json is not a JSON object`, where) };
  return { task: t };
}

export function readTaskText(read, key) {
  if (typeof key !== 'string' || !KEY_RE.test(key) || key.includes('..')) return null;
  return read(`tasks/${key}.json`);
}

// One comment, whole, by 1-based number.
export function buildComment(text, key, n, { where } = {}) {
  const { task, error } = parseTask(text, key, where);
  if (error) return { ok: false, text: error };
  const comments = Array.isArray(task.comments) ? task.comments : [];
  if (!Number.isInteger(n) || n < 1 || n > comments.length) {
    return { ok: false, text: `TASK COMMENT: ${key} has ${comments.length} comment(s); comment ${n} does not exist (valid: 1..${comments.length}).` };
  }
  const c = comments[n - 1] ?? {};
  return { ok: true, text: `${key} comment ${n}/${comments.length} - ${c.author ?? '?'} @ ${c.at ?? '?'}\n\n${String(c.body ?? '')}` };
}

// The text of the marker that opens `id` in this body (not a quoted/fenced mention, not another id's marker).
function excerptFor(body, id) {
  const re = /\[FINDING.HIGH:[^\]]*\]?/gi;
  let m;
  while ((m = re.exec(body))) {
    const line = body.slice(body.lastIndexOf('\n', m.index) + 1, m.index);
    if ((line.match(/`/g) || []).length % 2) continue; // inside a backtick span
    if (collectFindingMarkerState([{ body: m[0] }]).opened.has(id)) return body.slice(m.index);
  }
  return body;
}

function analyseFindings(comments) {
  const st = collectFindingMarkerState(comments);
  const per = comments.map((c) => collectFindingMarkerState([c]));
  const open = [...st.opened].filter((id) => !st.closed.has(id)).map((id) => {
    let idx = per.findIndex((p) => p.opened.has(id));
    if (idx < 0) idx = 0;
    return { id, n: idx + 1, excerpt: excerptFor(String(comments[idx]?.body ?? ''), id) };
  });
  const malformed = [];
  per.forEach((p, i) => p.malformed.forEach((msg) => malformed.push({ n: i + 1, msg })));
  return { open, malformed };
}

export function buildBrief(text, key, { maxChars = BRIEF_MAX_CHARS, invoke = DEFAULT_INVOKE, where } = {}) {
  const { task, error } = parseTask(text, key, where);
  if (error) return { ok: false, text: error, chars: error.length };
  const cmd = (n) => `--task-comment ${key} ${n}`;
  const arr = (v) => (Array.isArray(v) ? v : []);
  const commentsRaw = task.comments;
  const comments = arr(commentsRaw);
  const total = comments.length;
  const budget = maxChars - SLACK;

  // ---- 1. header (always) ----
  const H = [];
  H.push(`TASK BRIEF ${clip(oneLine(task.key ?? key), 40)} - ${clip(oneLine(task.title ?? '(no title)'), 200)}`);
  H.push(`status: ${clip(oneLine(task.status ?? '?'), 30)} | verification_tier: ${clip(oneLine(task.verification_tier ?? '(none)'), 30)} | requires_uat: ${clip(oneLine(task.requires_uat ?? '(unset)'), 10)} | priority: ${clip(oneLine(task.priority ?? '?'), 20)} | source_tier: ${clip(oneLine(task.source_tier ?? '?'), 20)}`);
  const listStr = (v, n) => clip(arr(v).map(oneLine).join(', ') || 'none', n);
  H.push(`labels: ${listStr(task.labels, 120)} | depends_on: ${listStr(task.depends_on, 120)} | linked_commits: ${arr(task.linked_commits).length} | linked_prs: ${arr(task.linked_prs).length}`);
  H.push(`(bounded view of tasks/${key}.json; open any comment whole: ${invoke} ${cmd('<N>')})`);
  if (commentsRaw !== undefined && !Array.isArray(commentsRaw)) H.push(`SHAPE PROBLEM: "comments" is not an array (${typeof commentsRaw}); no comments could be listed - check tasks/${key}.json`);
  const header = clip(H.join('\n'), HEADER_CAP + 400);

  // ---- 2. open FINDING-HIGH (ids + comment numbers always; excerpt while the cap allows) ----
  const { open, malformed } = analyseFindings(comments);
  const F = [`OPEN [FINDING-HIGH] (unresolved, any age): ${open.length || 'none'}`];
  let fLen = F[0].length;
  let shownF = 0;
  for (const f of open) {
    const base = `- ${clip(f.id, 60)} (comment ${f.n})`;
    const ex = oneLine(f.excerpt);
    const room = FINDINGS_CAP - fLen - base.length - 90;
    let line = base;
    if (room > 120 && ex) line = `${base}: ${clip(ex, Math.min(FINDING_EXCERPT_CAP, room))}${ex.length > Math.min(FINDING_EXCERPT_CAP, room) ? ` [SHORTENED; whole: ${cmd(f.n)}]` : ''}`;
    else if (fLen + base.length > FINDINGS_CAP) break;
    F.push(line); fLen += line.length + 1; shownF += 1;
  }
  if (shownF < open.length) F.push(`[OMITTED: ${open.length - shownF} more open finding(s): ${clip(open.slice(shownF).map((f) => `${clip(f.id, 40)}@${f.n}`).join(', '), 400)}; open each with ${cmd('<N>')}]`);
  if (malformed.length) {
    const parts = []; let len = 0;
    for (const x of malformed) { const p = `comment ${x.n}: ${clip(oneLine(x.msg), 100)}`; if (len + p.length > MALFORMED_CAP) break; parts.push(p); len += p.length + 2; }
    F.push(`MALFORMED FINDING MARKER(S) (${malformed.length}; the close guard refuses to close until fixed): ${parts.join('; ')}${parts.length < malformed.length ? ` [OMITTED: ${malformed.length - parts.length} more]` : ''} [open each whole: ${cmd('<N>')}]`);
  }
  const findings = F.join('\n');

  // ---- 3/4. acceptance criteria, description: complete unless the whole would not fit ----
  const ac = arr(task.acceptance_criteria).map((a) => (typeof a === 'string' ? a : JSON.stringify(a)));
  const desc = String(task.description ?? '');
  const acHead = `ACCEPTANCE CRITERIA (${ac.length}):`;
  const acFull = [acHead, ...ac.map((s) => `- ${s}`)].join('\n');
  const descFull = `DESCRIPTION:\n${desc || '(empty)'}`;

  // ---- 5/6. comments: list + newest inline ----
  const listHead = `ALL COMMENTS (${total}) - number, author, first line; open one whole: ${invoke} ${cmd('<N>')}`;
  const line = (c, i, w) => `${i + 1}. ${clip(oneLine(c?.author ?? '?'), 24)}: ${clip(oneLine(firstLine(c?.body)), w)}`;
  const listAt = (w) => comments.map((c, i) => line(c, i, w));
  const inlineFull = (i) => { const c = comments[i] ?? {}; return `--- comment ${i + 1}/${total} - ${clip(oneLine(c.author ?? '?'), 40)} @ ${clip(oneLine(c.at ?? '?'), 40)}\n${String(c.body ?? '')}\n--- end comment ${i + 1}`; };

  const fixedLen = header.length + findings.length + 4;
  // Everything complete: try with the list, then without it (all comments complete and numbered below make it
  // redundant: only the list is dropped, never content). Candidates are measured as FINAL text against the cap.
  const listText = total ? [listHead, ...listAt(FIRST_LINE_CAPS[0])].join('\n') : 'ALL COMMENTS (0): none';
  const commentsText = total ? `COMMENTS (all ${total}, complete):\n${comments.map((_, i) => inlineFull(i)).join('\n')}` : null;
  const out = [];
  for (const withList of total ? [true, false] : [true]) {
    const t = [header, findings, acFull, descFull, ...(withList ? [listText] : []), ...(commentsText ? [commentsText] : [])].join('\n\n');
    if (t.length <= maxChars - SLACK / 2) return { ok: true, text: t, chars: t.length, tokens: tok(t.length) };
  }

  // Does not fit: AC and description take what is left after the comment reserve; AC first.
  const reserve = total ? Math.min(RESERVE_COMMENTS, Math.floor(budget * 0.25)) : 0;
  const avail = Math.max(300, budget - fixedLen - reserve);
  const fitBlock = (head, items, room, kind, loc) => {
    const full = [head, ...items].join('\n');
    if (full.length <= room) return full;
    const per = Math.floor((room - head.length - 140) / Math.max(1, items.length));
    const lines = [head];
    let used = head.length;
    let shown = 0;
    for (let i = 0; i < items.length; i++) {
      const want = per >= 60 ? clip(items[i], per) : null;
      const l = want ?? (used + 40 < room - 140 ? clip(items[i], 40) : null);
      if (l === null || used + l.length + 1 > room - 140) break;
      lines.push(l); used += l.length + 1; shown += 1;
    }
    lines.push(`[SHORTENED: ${kind} cut to fit the ${BRIEF_MAX_TOKENS}-token brief${shown < items.length ? `; ${items.length - shown} item(s) omitted` : ''}. Whole: ${loc}]`);
    return lines.join('\n');
  };
  const descLines = `DESCRIPTION:\n${desc || '(empty)'}`;
  const acItems = ac.map((s) => `- ${s}`);
  let acRoom = Math.min(acFull.length, avail - Math.min(descLines.length, 300));
  acRoom = Math.max(acRoom, Math.min(acFull.length, 200));
  const acBlock = fitBlock(acHead, acItems, acRoom, 'acceptance criteria', `tasks/${key}.json "acceptance_criteria"`);
  const descRoom = Math.max(160, avail - acBlock.length);
  let descBlock = descFull;
  if (descFull.length > descRoom) {
    const m = `\n[SHORTENED: description is ${desc.length} chars. Whole: tasks/${key}.json "description"]`;
    descBlock = `DESCRIPTION:\n${clip(desc, Math.max(40, descRoom - 14 - m.length))}${m}`.replace('...\n[SHORTENED', '\n[SHORTENED');
  }
  out.push(header, findings, acBlock, descBlock);

  // comments region = everything left
  let region = budget - out.join('\n\n').length - 4 - 130; // 130: the "RECENT COMMENTS (...)" heading
  if (!total) { out.push('ALL COMMENTS (0): none'); const t = out.join('\n\n'); return { ok: true, text: t, chars: t.length, tokens: tok(t.length) }; }
  // list: widest first-line cap that fits in half the region; else newest-K only with an OMITTED marker
  const listBudget = Math.floor(region * 0.5);
  let list = null;
  for (const w of FIRST_LINE_CAPS) {
    const ls = listAt(w);
    if (listHead.length + ls.join('\n').length + 2 <= listBudget) { list = [listHead, ...ls].join('\n'); break; }
  }
  if (list === null) {
    const ls = listAt(FIRST_LINE_CAPS[FIRST_LINE_CAPS.length - 1]);
    const keep = [];
    let len = listHead.length + 160;
    for (let i = ls.length - 1; i >= 0; i--) { if (len + ls[i].length + 1 > listBudget) break; keep.unshift(ls[i]); len += ls[i].length + 1; }
    const omitted = ls.length - keep.length;
    list = [listHead, omitted ? `[OMITTED: comments 1..${omitted} are not in this list (${omitted} of ${total}); open any with ${invoke} ${cmd('<N>')}]` : null, ...keep].filter(Boolean).join('\n');
  }
  out.push(list);
  region -= list.length + 2;

  // newest comments inline, whole while they fit; the first that does not fit is shortened with a marker
  const inline = [];
  for (let i = total - 1; i >= 0; i--) {
    const w = inlineFull(i);
    if (w.length + 1 <= region) { inline.push(w); region -= w.length + 1; continue; }
    const c = comments[i] ?? {};
    const head = `--- comment ${i + 1}/${total} - ${clip(oneLine(c.author ?? '?'), 40)} @ ${clip(oneLine(c.at ?? '?'), 40)}\n`;
    const mk = `\n[SHORTENED: comment ${i + 1} is ${String(c.body ?? '').length} chars; whole: ${invoke} ${cmd(i + 1)}]\n--- end comment ${i + 1}`;
    const room = region - head.length - mk.length - 2;
    if (room >= 300) inline.push(`${head}${cut(String(c.body ?? ''), room).trimEnd()}${mk}`);
    break;
  }
  out.push(inline.length === total ? `COMMENTS (all ${total}, complete):\n${inline.reverse().join('\n')}`
    : `RECENT COMMENTS (${inline.length} of ${total} shown, newest last; the others only in the list above${inline.length ? '' : ' - none fit'}):\n${inline.reverse().join('\n')}`);
  const t = out.join('\n\n');
  return { ok: true, text: t, chars: t.length, tokens: tok(t.length) };
}
