// tests/mcp-portable.spec.js
// TASK-263 — portable MCP server (src/mcp-portable.js). Locks CU1/CU3, CU5/CU6, CU7 (+CU8 isolation).
// TASK-264 — report_framework_bug preview/confirm gate (CU5, CU6, CU8, CU9). gh is ALWAYS a stub here: no real issue is ever created.
import { describe, it, expect } from 'vitest';
import { readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createPortableServer, makeProjectResolver, registerCommandPrompts } from '../src/mcp-portable.js';
import { createServer } from '../src/mcp-server.js';
import { asyncRunner } from '../src/framework-bug-report.js';
import { REPO_ROOT } from './helpers/repoRoot.js';

async function connect(resolveProject, { prompts = false, ghRunner } = {}) {
  const { server, commandsDir } = createPortableServer({ resolveProject, assetRoot: REPO_ROOT, ghRunner });
  if (prompts) await registerCommandPrompts(server, commandsDir);
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '0' }, { capabilities: {} });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return client;
}
const call = (c, name, args = {}) => c.callTool({ name, arguments: args });
const body = (r) => r.content[0].text;

const ANSWERS = {
  project_name: 'demo', project_description: 'd', project_type: 'cli-tool', target_users: 'devs',
  primary_use_cases: ['automation'], success_criteria: 'ok', problem_statement: 'p', goals: ['g'],
  scope_in: ['a'], scope_out: ['b'], cli_language: 'node', distribution_channel: 'npm', command_structure: 'flat',
};

describe('TASK-263 portable MCP server', () => {
  it('no_project_or_missing_dir_errors_and_writes_nothing (CU5, CU6)', async () => {
    // Harm prevented: silently initializing/writing into cwd or a freshly created wrong folder.
    const cwdBefore = readdirSync(process.cwd()).sort();
    const noProject = await connect(makeProjectResolver({ env: {}, getRoots: async () => [] }));
    const r1 = await call(noProject, 'init_project', { answers: ANSWERS });
    expect(r1.isError).toBe(true);
    expect(body(r1)).toMatch(/HALPHY_PROJECT_DIR/);
    const lr = await call(noProject, 'list_ready');
    expect(lr.isError).toBe(true);
    expect(body(lr)).toMatch(/HALPHY_PROJECT_DIR/);

    const missing = join(tmpdir(), `halphy-missing-${Date.now()}`);
    const gone = await connect(makeProjectResolver({ env: { HALPHY_PROJECT_DIR: missing }, getRoots: async () => [] }));
    const r2 = await call(gone, 'init_project', { answers: ANSWERS });
    expect(r2.isError).toBe(true);
    expect(existsSync(missing)).toBe(false);
    expect(readdirSync(process.cwd()).sort()).toEqual(cwdBefore);
  });

  it('load_skill_rejects_traversal_and_unknown_names_listing_valid_ones (CU7; CU8 plugin server has no prompts)', async () => {
    // Harm prevented: reading files outside skills/ through a crafted name.
    const c = await connect(makeProjectResolver({ env: {}, getRoots: async () => [] }), { prompts: true });
    for (const name of ['../../package.json', 'nope', '/etc/passwd', 'orchestrator-routing/../../x']) {
      const r = await call(c, 'load_skill', { name });
      expect(r.isError, name).toBe(true);
      expect(body(r)).toContain('orchestrator-routing');
      expect(body(r)).not.toContain('"name": "halphy"');
    }
    const ok = await call(c, 'load_skill', { name: 'orchestrator-routing' });
    expect(ok.isError).toBeFalsy();
    expect((await c.listPrompts()).prompts.map((p) => p.name)).toContain('init-project');
    // CU8: the plugin-facing createServer must keep advertising no prompts (Claude Code already has the commands).
    const plugin = createServer({ repoRoot: tmpdir() });
    const [pct, pst] = InMemoryTransport.createLinkedPair();
    const pc = new Client({ name: 't', version: '0' }, { capabilities: {} });
    await Promise.all([plugin.connect(pst), pc.connect(pct)]);
    expect(pc.getServerCapabilities().prompts).toBeUndefined();
  });
  it('report_framework_bug_previews_scrubbed_then_files_only_the_previewed_text (TASK-264 CU5, CU6, CU8, CU9)', async () => {
    // Harm prevented: a secret, or text the user never saw, leaving the machine for a public GitHub issue.
    const calls = [];
    const ghRunner = (cmd, args) => {
      calls.push([cmd, ...args]);
      if (args[0] === 'issue') return { status: 0, stdout: 'https://github.com/lordiwa/halphy/issues/999\n', stderr: '' };
      return { status: 0, stdout: 'gh version 2.0.0', stderr: '' };
    };
    const c = await connect(makeProjectResolver({ env: {}, getRoots: async () => [] }), { ghRunner });
    expect((await c.listTools()).tools.map((t) => t.name)).not.toContain('mcp_build_status');
    const SECRET = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
    const fields = {
      title: 'Crash with token ' + SECRET, observed: 'boom, env GITHUB_TOKEN=hunter2secret', expected: 'no crash',
      steps: '1. run', environment: 'win', severity: 'high', evidence: 'key sk-ant-' + 'abcdefghij0123456789',
    };
    const preview = await call(c, 'report_framework_bug', fields);
    const pv = JSON.parse(body(preview));
    expect(pv.mode).toBe('preview');
    expect(calls).toEqual([]); // CU5: no gh at all, not even detection
    const shown = pv.title + pv.body;
    for (const leak of [SECRET, 'hunter2secret', 'sk-ant-abcdefghij']) expect(shown).not.toContain(leak); // CU9
    expect(shown).toContain('[REDACTED');
    // CU8: any change to the content rejects the confirm, with no gh call.
    const tampered = await call(c, 'report_framework_bug', { ...fields, observed: 'something else', confirm: true, preview_id: pv.preview_id });
    expect(tampered.isError).toBe(true);
    expect(body(tampered)).toMatch(/preview/i);
    // N-4: over-long fields are rejected up front with a clear message, nothing runs
    const long = await call(c, 'report_framework_bug', { ...fields, title: 'T'.repeat(301) });
    expect(long.isError).toBe(true);
    expect(body(long)).toMatch(/300/);
    const longText = await call(c, 'report_framework_bug', { ...fields, observed: 'o'.repeat(20_001) });
    expect(longText.isError).toBe(true);
    const noId = await call(c, 'report_framework_bug', { ...fields, confirm: true });
    expect(noId.isError).toBe(true);
    expect(calls).toEqual([]);
    // CU6: the matching confirm files once; a repeated confirm does not open a second issue.
    const filed = JSON.parse(body(await call(c, 'report_framework_bug', { ...fields, confirm: true, preview_id: pv.preview_id })));
    expect(filed.url).toBe('https://github.com/lordiwa/halphy/issues/999');
    const create = calls.filter((a) => a[1] === 'issue');
    expect(create).toHaveLength(1);
    expect(create[0].join(' ')).toContain('--repo lordiwa/halphy');
    expect(create[0].join(' ')).not.toContain(SECRET); // CU9: what is filed is scrubbed
    await call(c, 'report_framework_bug', { ...fields, confirm: true, preview_id: pv.preview_id });
    expect(calls.filter((a) => a[1] === 'issue')).toHaveLength(1);
  });

  it('report_framework_bug_confirm_needs_a_preview_issued_by_this_server_and_concurrent_confirms_file_once (TASK-264 R-2, R-3)', async () => {
    // Harm prevented: publishing a report no one previewed in this session (forged/stale id), or a double-click opening two public issues.
    const creates = [];
    const ghRunner = (cmd, args) => {
      if (args[0] === 'issue') { creates.push(args); return asyncRunner(process.execPath, ['-e', "setTimeout(()=>console.log('https://github.com/lordiwa/halphy/issues/7'),800)"], { timeout: 20_000 }); } // a REAL 800 ms child
      return { status: 0, stdout: 'gh', stderr: '' };
    };
    const fields = { title: 'T', observed: 'o', expected: 'e', steps: 's', environment: 'env', severity: 'low' };
    const mk = () => connect(makeProjectResolver({ env: {}, getRoots: async () => [] }), { ghRunner });
    const first = await mk();
    const id = JSON.parse(body(await call(first, 'report_framework_bug', fields))).preview_id;
    const fresh = await mk(); // same content => same id, but this process never issued it
    const foreign = await call(fresh, 'report_framework_bug', { ...fields, confirm: true, preview_id: id });
    expect(foreign.isError).toBe(true);
    expect(creates).toHaveLength(0);
    const filing = Promise.all([1, 2].map(() => call(first, 'report_framework_bug', { ...fields, confirm: true, preview_id: id })));
    // N-8: a slow gh (a real 800 ms child) must not freeze the server: another request is answered while the filing is still pending (ordering, not ms)
    let settled = false;
    filing.then(() => { settled = true; });
    await first.listTools();
    expect(settled).toBe(false);
    const both = await filing;
    expect(creates).toHaveLength(1);
    for (const r of both) expect(JSON.parse(body(r)).url).toBe('https://github.com/lordiwa/halphy/issues/7');
  });
});
