// TASK-271. Harm lines are on each test.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CM = resolve(__dirname, '..', 'context-monitor');
const ID = '20260101T000000Z-aaaaaaaa';
let root;

function run(script, input) {
  const r = spawnSync(process.execPath, [join(CM, script)], { input: JSON.stringify(input), encoding: 'utf8' });
  return r.stdout ? JSON.parse(r.stdout) : null;
}
function transcript(tokens) {
  const p = join(root, 't.jsonl');
  const a = (extra) => JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: tokens } }, ...extra });
  writeFileSync(p, [a({}), a({ isSidechain: true, message: { usage: { input_tokens: 9e9 } } })].join('\n') + '\n');
  return p;
}
const input = (tokens, extra = {}) => ({
  session_id: 's1', cwd: root, transcript_path: transcript(tokens), context_window: { context_window_size: 1000000 }, ...extra,
});
const cpPath = () => join(root, 'state', 'sessions', ID, 'context-checkpoint.json');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cm271-'));
  mkdirSync(join(root, 'state', 'sessions', ID), { recursive: true });
  writeFileSync(join(root, 'state', 'session.json'), JSON.stringify({ active_session_id: ID }));
  writeFileSync(join(root, 'state', 'sessions', ID, 'session.json'), '{"handoff_summary":"mine"}');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('context stop hook (TASK-271)', () => {
  // Harm: a long session passes 35% unnoticed in the desktop app (no statusline), or nags every turn / loops on its own block.
  it('CU9: blocks once per crossing, checkpoints without touching session.json, re-arms below threshold', () => {
    expect(run('stop-hook.mjs', input(200000))).toBeNull();
    const first = run('stop-hook.mjs', input(400000));
    expect(first.decision).toBe('block');
    expect(first.reason).toContain('pausá con /clear, o compactá');
    expect(JSON.parse(readFileSync(cpPath(), 'utf8')).used_percent).toBe(40); // sidechain line ignored
    expect(readFileSync(join(root, 'state', 'sessions', ID, 'session.json'), 'utf8')).toBe('{"handoff_summary":"mine"}');
    expect(run('stop-hook.mjs', input(420000))).toBeNull();
    expect(run('stop-hook.mjs', input(100000))).toBeNull();
    expect(run('stop-hook.mjs', input(400000))?.decision).toBe('block');
    expect(run('stop-hook.mjs', input(900000, { session_id: 's2', stop_hook_active: true }))).toBeNull();
  });

  // Harm: halphy looks like it monitors context when it cannot, or repeats the warning every turn.
  it('CU12: says once that context cannot be measured', () => {
    const noData = { session_id: 's9', cwd: root };
    expect(run('stop-hook.mjs', noData).reason).toContain('NO está vigilando');
    expect(run('stop-hook.mjs', noData)).toBeNull();
  });

  // Harm: an auto-compaction wipes context with no handoff state saved (hook not wired = never runs).
  it('CU10: PreCompact checkpoints, and the plugin wires Stop + PreCompact', () => {
    run('pre-compact.mjs', { ...input(500000), trigger: 'auto' });
    expect(JSON.parse(readFileSync(cpPath(), 'utf8')).trigger).toBe('precompact-auto');
    const h = JSON.parse(readFileSync(resolve(__dirname, '..', 'hooks', 'hooks.json'), 'utf8')).hooks;
    expect(JSON.stringify(h.Stop)).toContain('context-monitor/stop-hook.mjs');
    expect(JSON.stringify(h.PreCompact)).toContain('context-monitor/pre-compact.mjs');
  });
});
