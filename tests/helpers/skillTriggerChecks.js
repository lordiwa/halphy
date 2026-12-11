// TASK-270 (CU15/CU16): pure checks over the orchestrator-routing skill split.
// `core` is SKILL.md text; `refs` is { '<file>.md': text } for references/. No I/O here.
// A trigger is a markdown table row in the core that names `references/<file>.md`; the row's text
// must also contain the `## ` heading title of every section that file holds.
// TASK-272: generalized with opts { dir, coreName } so the same check covers CLAUDE.md + docs/rules/;
// the defaults keep the TASK-270 behavior and messages unchanged.

export function checkSkillTriggers(core, refs, opts = {}) {
  const { dir = 'references', coreName = 'SKILL.md' } = opts;
  const REF_RE = new RegExp(`${dir.replace(/[/.]/g, '\\$&')}\\/([\\w.-]+\\.md)`, 'g');
  const problems = [];
  const rows = core.split('\n').filter((l) => l.trimStart().startsWith('|'));
  const rowsByFile = new Map();
  for (const row of rows) {
    for (const m of row.matchAll(REF_RE)) {
      if (!rowsByFile.has(m[1])) rowsByFile.set(m[1], []);
      rowsByFile.get(m[1]).push(row);
      if (!(m[1] in refs)) problems.push(`BROKEN TRIGGER: ${coreName} names ${dir}/${m[1]} but that file does not exist`);
    }
  }
  // L-1: a <dir>/<file>.md named anywhere in the core prose must exist too, not only in table rows.
  for (const m of new Set([...core.matchAll(REF_RE)].map((x) => x[1]))) {
    const msg = `BROKEN TRIGGER: ${coreName} names ${dir}/${m} but that file does not exist`;
    if (!(m in refs) && !problems.includes(msg)) problems.push(msg);
  }
  for (const [file, text] of Object.entries(refs)) {
    const fileRows = rowsByFile.get(file);
    if (!fileRows) { problems.push(`ORPHAN FILE: ${dir}/${file} has no trigger row in ${coreName}`); continue; }
    for (const h of text.split('\n').filter((l) => l.startsWith('## ')).map((l) => l.slice(3).trim())) {
      if (!fileRows.some((r) => r.includes(h))) problems.push(`ORPHAN SECTION: "${h}" in ${dir}/${file} is not named by its trigger row`);
    }
  }
  return problems;
}

// TASK-272 CU3 (+M-1): Claude Code expands `@path` imports of CLAUDE.md at startup (and follows nested
// imports), so ANY `@<path>.md` import in the core outside code spans/fences could reload the rules at
// every chat start: relative, absolute, backslash, or indirect via another file. One problem per import.
export function checkNoRulesImports(core) {
  const prose = core.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  const out = [];
  for (const m of prose.matchAll(/(?:^|[\s(])@([^\s)`'"]+\.md)/g)) {
    out.push(`IMPORT: CLAUDE.md @-imports ${m[1]}, which reloads the rules at every startup`);
  }
  return out;
}
