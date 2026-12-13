// TASK-271. Harm lines are on each test.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CM = resolve(__dirname, '..', 'context-monitor');
const ID = '20260101T000000Z-aaaaaaaa';
let root;

function run(script, input) {
  const r = spawnSync(process.execPath, [join(CM, script)], { input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: '' } });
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

  // Harm: an auto-compaction wipes context and the saved handoff is empty (nulls) or never read back.
  it('CU10: PreCompact saves REAL state, SessionStart reads it back until the handoff is refreshed, hooks are wired', () => {
    const sp = join(root, 'state', 'sessions', ID, 'session.json');
    writeFileSync(sp, JSON.stringify({
      active_task: 'TASK-9', workflow_step: 'impl', handoff_summary: 'HS', next_action: 'NA', updated_at: '2020-01-01T00:00:00.000Z',
    }));
    const before = readFileSync(sp, 'utf8');
    // documented PreCompact input: no context_window, no last_assistant_message -> text comes from the transcript
    const t = transcript(500000);
    run('pre-compact.mjs', { session_id: 's1', cwd: root, transcript_path: t, trigger: 'auto' });
    const cp = JSON.parse(readFileSync(cpPath(), 'utf8'));
    expect(cp).toMatchObject({ trigger: 'precompact-auto', active_task: 'TASK-9', workflow_step: 'impl', handoff_summary: 'HS', next_action: 'NA', transcript_path: t });
    expect(readFileSync(sp, 'utf8')).toBe(before); // hooks never write session.json
    const out = run('checkpoint-restore.mjs', { cwd: root });
    expect(out.hookSpecificOutput.hookEventName).toBe('SessionStart');
    expect(out.hookSpecificOutput.additionalContext).toContain('"next_action": "NA"');
    // R2-1: a refresh that rewrites the handoff but leaves updated_at alone must NOT re-inject the stale copy
    writeFileSync(sp, JSON.stringify({ ...JSON.parse(before), handoff_summary: 'FRESH-HS', next_action: 'FRESH-NA' }));
    expect(run('checkpoint-restore.mjs', { cwd: root })).toBeNull();
    // and a bumped updated_at alone also counts as refreshed
    writeFileSync(sp, JSON.stringify({ ...JSON.parse(before), updated_at: new Date(Date.now() + 60000).toISOString() }));
    expect(run('checkpoint-restore.mjs', { cwd: root })).toBeNull();
    const h = JSON.parse(readFileSync(resolve(__dirname, '..', 'hooks', 'hooks.json'), 'utf8')).hooks;
    expect(JSON.stringify(h.Stop)).toContain('context-monitor/stop-hook.mjs');
    expect(JSON.stringify(h.PreCompact)).toContain('context-monitor/pre-compact.mjs');
    expect(JSON.stringify(h.SessionStart)).toContain('context-monitor/checkpoint-restore.mjs');
  });

  const sdir = () => { const d = join(root, '.claude', 'context-monitor'); mkdirSync(d, { recursive: true }); return d; };

  // Harm: UAT-measured miss: the Stop input claimed a 1M window (own 19%) while the statusline read 47% of the real
  // ~400K, so the 35% pause never fired in the terminal.
  it('CU9: the higher of own measurement and the statusline .pct decides', () => {
    writeFileSync(join(sdir(), '.pct-s1'), '47');
    expect(run('stop-hook.mjs', input(189778)).reason).toContain('pausá con /clear, o compactá');
    expect(JSON.parse(readFileSync(cpPath(), 'utf8'))).toMatchObject({ used_percent: 47, source: 'statusline', context_window_size: null });
    expect(run('stop-hook.mjs', input(189778))).toBeNull(); // once per crossing, on the combined reading
  });

  // Harm: a .pct left from before a /compact pauses a fresh context; or a live-but-lagging .pct (turn ending after a
  // >2 min tool call) is discarded, re-arms, and the next fresh .pct fires the notice twice for one crossing.
  it('CU9: a stale .pct neither pauses nor re-arms', () => {
    const d = sdir();
    const aged = (v) => { writeFileSync(join(d, '.pct-s3'), v); const o = new Date(Date.now() - 600000); utimesSync(join(d, '.pct-s3'), o, o); };
    const at = (tok) => run('stop-hook.mjs', input(tok, { session_id: 's3' }));
    aged('47');
    expect(at(189778)).toBeNull(); // stale, own 19%: no pause
    writeFileSync(join(d, '.pct-s3'), '48');
    expect(at(189778).decision).toBe('block'); // fresh: notice
    aged('48');
    expect(at(189778)).toBeNull(); // stale + own below: must not re-arm...
    writeFileSync(join(d, '.pct-s3'), '48');
    expect(at(189778)).toBeNull(); // ...so a fresh .pct does not notify a second time
    // PreCompact clears the pre-compaction evidence (session-start.mjs is not wired under the plugin)
    run('pre-compact.mjs', { session_id: 's3', cwd: root, transcript_path: transcript(1000), trigger: 'manual' });
    expect(existsSync(join(d, '.pct-s3'))).toBe(false);
    expect(existsSync(join(d, '.instructed-s3'))).toBe(true); // kept: only a later reading below 35% re-arms
  });

  // 4th spec, over the min(criteria,3) cap, justified: dangerous surface (fs unlink/state mutation driven by
  // untrusted hook input). Harm: a hostile/odd session_id deleted <cwd>/state/session.json (probe-confirmed) and
  // a session in a subdir looked for the bundle under the wrong root (false "no active session", double notices).
  it('session_id cannot escape the sentinel dir; a subdir cwd resolves the project root; statusline % alone decides when there is no own measurement', () => {
    const ptr = join(root, 'state', 'session.json');
    run('stop-hook.mjs', input(100000, { session_id: '/../../../state/session.json' }));
    expect(existsSync(ptr)).toBe(true);
    const sub = join(root, 'a', 'b');
    mkdirSync(sub, { recursive: true });
    const viaSub = run('stop-hook.mjs', input(400000, { cwd: sub }));
    expect(viaSub.reason).toContain('context-checkpoint.json'); // bundle found from the subdir
    expect(existsSync(join(root, '.claude', 'context-monitor', '.instructed-s1'))).toBe(true);
    // terminal: no measurement in the Stop input, statusline persisted 50%
    mkdirSync(join(root, '.claude', 'context-monitor'), { recursive: true });
    writeFileSync(join(root, '.claude', 'context-monitor', '.pct-s7'), '50');
    expect(run('stop-hook.mjs', { session_id: 's7', cwd: root }).reason).toContain('50%');
    // R2-4: CLAUDE_PROJECT_DIR holding state/session.json wins even when cwd is a sibling checkout
    const sibling = mkdtempSync(join(tmpdir(), 'cm271-sib-'));
    const viaEnv = spawnSync(process.execPath, [join(CM, 'stop-hook.mjs')], {
      input: JSON.stringify(input(400000, { session_id: 's8', cwd: sibling })), encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
    rmSync(sibling, { recursive: true, force: true });
    expect(JSON.parse(viaEnv.stdout).reason).toContain('context-checkpoint.json');
    // L-e: an implausible window size is no data (CU12), never "50000000%"
    expect(run('stop-hook.mjs', input(400000, { session_id: 's9', context_window: { context_window_size: 1 } })).reason).toContain('NO está vigilando');
    // R2-3: an unsafe bundle id in the pointer writes nothing outside state/sessions/
    mkdirSync(join(root, 'evil'), { recursive: true });
    writeFileSync(join(root, 'evil', 'session.json'), '{}');
    writeFileSync(ptr, JSON.stringify({ active_session_id: '../../evil' }));
    run('stop-hook.mjs', input(400000, { session_id: 's10' }));
    expect(existsSync(join(root, 'evil', 'context-checkpoint.json'))).toBe(false);
  });
});
