// tests/mcp-portable.spec.js
// TASK-263 — portable MCP server (src/mcp-portable.js). Locks CU1/CU3, CU5/CU6, CU7 (+CU8 isolation).
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readdirSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createPortableServer, makeProjectResolver, registerCommandPrompts } from '../src/mcp-portable.js';
import { createServer } from '../src/mcp-server.js';
import { REPO_ROOT } from './helpers/repoRoot.js';

async function connect(resolveProject, { prompts = false } = {}) {
  const { server, commandsDir } = createPortableServer({ resolveProject, assetRoot: REPO_ROOT });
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
    expect((await call(noProject, 'list_ready')).isError).toBe(true);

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
    expect(plugin.server._capabilities?.prompts).toBeUndefined();
  });

  it('init_project_creates_then_is_idempotent (CU1, CU3)', async () => {
    // Harm prevented: a second init overwriting PROJECT.md or duplicating the seeded backlog.
    const dir = mkdtempSync(join(tmpdir(), 'halphy-portable-'));
    const c = await connect(makeProjectResolver({ env: { HALPHY_PROJECT_DIR: dir }, getRoots: async () => [] }));
    const first = JSON.parse(body(await call(c, 'init_project', { answers: ANSWERS })));
    expect(first.state).toBe('created');
    expect(existsSync(join(dir, 'state', 'session.json'))).toBe(true);
    const project = readFileSync(join(dir, 'PROJECT.md'), 'utf8');
    const tasks = readdirSync(join(dir, 'tasks')).length;
    expect(tasks).toBeGreaterThan(0);
    const second = JSON.parse(body(await call(c, 'init_project', { answers: { ...ANSWERS, project_name: 'other' } })));
    expect(second.state).toBe('already_initialized');
    expect(readFileSync(join(dir, 'PROJECT.md'), 'utf8')).toBe(project);
    expect(readdirSync(join(dir, 'tasks')).length).toBe(tasks);
  });
});
