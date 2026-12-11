// task-brief (TASK-274): a bounded view of the active ticket for RESUME FIRST step 3, so startup does not
// read a whole ticket file (comments are ~90% of it). READ-ONLY: never writes a ticket, never changes the
// file format. Open-finding detection reuses collectFindingMarkerState (the parser the close guards use).
//
// Contract: at most BRIEF_MAX_TOKENS (by the same chars/CHARS_PER_TOKEN estimator as the context budget);
// description and acceptance criteria shown (shortened only with a visible marker); every unresolved
// [FINDING-HIGH] shown regardless of age; the newest comments inline as far as they fit; a numbered list of
// ALL comments (number, author, first line); anything shortened says how to open it whole.
// Comment numbers are 1-based positions in the ticket's `comments` array.

import { collectFindingMarkerState } from './finding-markers.js';

export const BRIEF_MAX_TOKENS = 4000;
const CHARS_PER_TOKEN = 2.75; // same value as context-budget.js CHARS_PER_TOKEN (kept local: no import cycle)
export const BRIEF_MAX_CHARS = Math.floor(BRIEF_MAX_TOKENS * CHARS_PER_TOKEN);

const DESC_CAP = 1800;
const AC_ITEM_CAP = 600;
const FINDING_EXCERPT_CAP = 450;
const MAX_FINDINGS_SHOWN = 6;
const FIRST_LINE_CAPS = [90, 60, 40, 24];
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const cmd = (key, n) => `node bin/init.js --task-comment ${key} ${n}`;
const firstLine = (s) => String(s ?? '').split(/\r?\n/).find((l) => l.trim()) ?? '';
const clip = (s, cap) => (s.length > cap ? `${s.slice(0, cap).trimEnd()}...` : s);

function notFound(key, why) {
  return `TASK BRIEF: cannot build a brief for ${key}: ${why}. Nothing is shown (no content is invented); check tasks/${key}.json.`;
}

export function parseTask(text, key) {
  if (text == null) return { error: notFound(key, `tasks/${key}.json was not found`) };
  let t;
  try { t = JSON.parse(text); } catch { return { error: notFound(key, `tasks/${key}.json is not valid JSON`) }; }
  if (t === null || typeof t !== 'object' || Array.isArray(t)) return { error: notFound(key, `tasks/${key}.json is not a JSON object`) };
  return { task: t };
}

export function readTaskText(read, key) {
  if (typeof key !== 'string' || !KEY_RE.test(key) || key.includes('..')) return null;
  return read(`tasks/${key}.json`);
}

// One comment, whole, by 1-based number.
export function buildComment(text, key, n) {
  const { task, error } = parseTask(text, key);
  if (error) return { ok: false, text: error };
  const comments = Array.isArray(task.comments) ? task.comments : [];
  if (!Number.isInteger(n) || n < 1 || n > comments.length) {
    return { ok: false, text: `TASK COMMENT: ${key} has ${comments.length} comment(s); comment ${n} does not exist (valid: 1..${comments.length}).` };
  }
  const c = comments[n - 1] ?? {};
  return { ok: true, text: `${key} comment ${n}/${comments.length} - ${c.author ?? '?'} @ ${c.at ?? '?'}\n\n${String(c.body ?? '')}` };
}

function openFindings(comments) {
  const st = collectFindingMarkerState(comments);
  const open = [...st.opened].filter((id) => !st.closed.has(id));
  const out = [];
  for (const id of open) {
    let idx = comments.findIndex((c) => collectFindingMarkerState([c]).opened.has(id));
    if (idx < 0) idx = 0;
    const body = String(comments[idx]?.body ?? '');
    const m = /\[FINDING.HIGH:/i.exec(body);
    out.push({ id, n: idx + 1, excerpt: body.slice(m ? m.index : 0) });
  }
  return { open: out, malformed: st.malformed };
}

export function buildBrief(text, key, { maxChars = BRIEF_MAX_CHARS } = {}) {
  const { task, error } = parseTask(text, key);
  if (error) return { ok: false, text: error, chars: error.length };
  const comments = Array.isArray(task.comments) ? task.comments : [];
  const total = comments.length;
  const L = [];
  L.push(`TASK BRIEF ${task.key ?? key} - ${task.title ?? '(no title)'}`);
  L.push(`status: ${task.status ?? '?'} | verification_tier: ${task.verification_tier ?? '(none)'} | requires_uat: ${task.requires_uat ?? '(unset)'}`);
  L.push('(bounded view; open the whole ticket with the comment commands below or by reading tasks/' + key + '.json)');
  L.push('');

  const desc = String(task.description ?? '');
  L.push('DESCRIPTION:');
  L.push(desc.length > DESC_CAP ? `${desc.slice(0, DESC_CAP).trimEnd()}\n[SHORTENED: description is ${desc.length} chars; shown ${DESC_CAP}. Whole text: tasks/${key}.json field "description"]` : desc || '(empty)');
  L.push('');

  const ac = Array.isArray(task.acceptance_criteria) ? task.acceptance_criteria : [];
  L.push(`ACCEPTANCE CRITERIA (${ac.length}):`);
  ac.forEach((a, i) => {
    const s = typeof a === 'string' ? a : JSON.stringify(a);
    L.push(s.length > AC_ITEM_CAP ? `- ${s.slice(0, AC_ITEM_CAP).trimEnd()}\n  [SHORTENED: criterion ${i + 1} is ${s.length} chars; shown ${AC_ITEM_CAP}. Whole: tasks/${key}.json acceptance_criteria[${i}]]` : `- ${s}`);
  });
  L.push('');

  const { open, malformed } = openFindings(comments);
  L.push(`OPEN [FINDING-HIGH] (unresolved, any age): ${open.length || 'none'}`);
  for (const f of open.slice(0, MAX_FINDINGS_SHOWN)) {
    const cut = f.excerpt.length > FINDING_EXCERPT_CAP;
    L.push(`- ${f.id} (comment ${f.n}): ${cut ? f.excerpt.slice(0, FINDING_EXCERPT_CAP).trimEnd() : f.excerpt}${cut ? ` [SHORTENED; whole: ${cmd(key, f.n)}]` : ''}`);
  }
  if (open.length > MAX_FINDINGS_SHOWN) {
    L.push(`[SHORTENED: ${open.length - MAX_FINDINGS_SHOWN} more open finding(s): ${open.slice(MAX_FINDINGS_SHOWN).map((f) => `${f.id} (comment ${f.n})`).join(', ')}; open each with ${cmd(key, '<N>')}]`);
  }
  if (malformed.length) L.push(`MALFORMED FINDING MARKER(S) (${malformed.length}) in the comments - the close guard will refuse to close until fixed: ${clip(malformed.join('; '), 400)}`);
  L.push('');

  // Fixed part is in place; choose a first-line width so the full numbered list fits with some room left for inline comments.
  const fixed = L.join('\n');
  const idxLines = (cap) => comments.map((c, i) => `${i + 1}. ${c?.author ?? '?'}: ${clip(firstLine(c?.body), cap).replace(/\s+/g, ' ')}`);
  let index = idxLines(FIRST_LINE_CAPS[0]);
  for (const cap of FIRST_LINE_CAPS) {
    index = idxLines(cap);
    if (fixed.length + index.join('\n').length + 400 <= maxChars * 0.8) break;
  }
  const indexHead = `ALL COMMENTS (${total}) - number, author, first line; open one whole with \`${cmd(key, '<N>')}\`:`;
  const indexBlock = [indexHead, ...(index.length ? index : ['(no comments)'])].join('\n');

  let budget = maxChars - fixed.length - indexBlock.length - 200;
  const inline = []; // newest first
  let stopped = false;
  for (let i = total - 1; i >= 0 && !stopped; i--) {
    const c = comments[i] ?? {};
    const head = `--- comment ${i + 1}/${total} - ${c.author ?? '?'} @ ${c.at ?? '?'}`;
    const body = String(c.body ?? '');
    const whole = `${head}\n${body}`;
    if (whole.length + 2 <= budget) { inline.push(whole); budget -= whole.length + 2; continue; }
    stopped = true;
    const marker = `\n[SHORTENED: comment ${i + 1} is ${body.length} chars; whole: ${cmd(key, i + 1)}]`;
    const room = budget - head.length - marker.length - 4;
    if (room >= 300) inline.push(`${head}\n${body.slice(0, room).trimEnd()}${marker}`);
  }
  const out = [fixed, indexBlock, ''];
  if (total === 0) out.push('RECENT COMMENTS: none');
  else {
    const complete = inline.filter((s) => !s.includes('\n[SHORTENED: comment ')).length;
    out.push(complete === total ? `COMMENTS (all ${total}, complete):` : `RECENT COMMENTS (${inline.length} of ${total} shown, newest last; older ones are only in the list above - open them with the command above):`);
    out.push(...inline.reverse());
  }
  const result = out.join('\n');
  return { ok: true, text: result, chars: result.length, tokens: Math.ceil(result.length / CHARS_PER_TOKEN) };
}
