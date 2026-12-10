// tests/e2e/mcp-portable-init.spec.js
// TASK-263 — portable MCP server, real disk I/O (runInit into a temp dir): CU1, CU3, CU4.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, readdirSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createPortableServer, makeProjectResolver } from '../../src/mcp-portable.js';
import { REPO_ROOT } from '../helpers/repoRoot.js';

async function connect(resolveProject) {
  const { server } = createPortableServer({ resolveProject, assetRoot: REPO_ROOT });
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

describe('TASK-263 portable MCP server (disk)', () => {
  it('init_project_creates_then_is_idempotent_and_roots_resolve (CU1, CU3, CU4)', async () => {
    // Harm prevented: a second init overwriting PROJECT.md or duplicating the seeded backlog.
    const dir = mkdtempSync(join(tmpdir(), 'halphy-portable-'));
    const c = await connect(makeProjectResolver({ env: { HALPHY_PROJECT_DIR: dir }, getRoots: async () => [] }));
    const first = JSON.parse(body(await call(c, 'init_project', { answers: ANSWERS })));
    expect(first.state).toBe('created');
    // TASK-264 CU11. Harm prevented: hooks/statusLine pointing into the ephemeral npx cache (errors when the project is opened in Claude Code).
    const everyFile = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? everyFile(join(d, e.name)) : [join(d, e.name)]));
    const needles = [REPO_ROOT, REPO_ROOT.replaceAll('\\', '/'), 'context-monitor'];
    for (const f of everyFile(dir)) {
      const t = readFileSync(f, 'utf8');
      for (const n of needles) expect(t.includes(n), `${f} mentions ${n}`).toBe(false);
    }
    expect(existsSync(join(dir, 'state', 'session.json'))).toBe(true);
    const project = readFileSync(join(dir, 'PROJECT.md'), 'utf8');
    const tasks = readdirSync(join(dir, 'tasks')).length;
    expect(tasks).toBeGreaterThan(0);
    const second = JSON.parse(body(await call(c, 'init_project', { answers: { ...ANSWERS, project_name: 'other' } })));
    expect(second.state).toBe('already_initialized');
    expect(readFileSync(join(dir, 'PROJECT.md'), 'utf8')).toBe(project);
    expect(readdirSync(join(dir, 'tasks')).length).toBe(tasks);
    // Lazy binding: tools bound to the resolved project (harm: tools reading an undefined/wrong root).
    expect(JSON.parse(body(await call(c, 'list_ready'))).length).toBeGreaterThan(0);
    // CU4: roots-only client resolves to its first root.
    const viaRoots = await connect(makeProjectResolver({ env: {}, getRoots: async () => [pathToFileURL(dir).href] }));
    expect(JSON.parse(body(await call(viaRoots, 'list_ready'))).length).toBeGreaterThan(0);
  });
});
