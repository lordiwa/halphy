#!/usr/bin/env node
// src/mcp-portable.js
// TASK-263 — the PORTABLE Halphy MCP server: use Halphy from any MCP client
// (Claude Desktop, Cursor, ...), not only as a Claude Code plugin.
//
// It REUSES createServer (src/mcp-server.js: task tools, kb_lookup, ...) and adds,
// on top, what Claude Code gets from commands/, skills/, agents/ and Bash:
//   - tools: init_project, get_mode, set_mode (the CLIs the commands run via Bash),
//   - tools list_skills / load_skill, list_roles / load_role (many clients are tools-only),
//   - resources halphy://skills/<name>[/<reference>],
//   - prompts: the commands/*.md, rewritten to point at the tools above.
// The plugin server (dist/mcp-server.cjs) is untouched and exposes none of this.
//
// PROJECT DIRECTORY (never process.cwd()): HALPHY_PROJECT_DIR, else the client's first
// MCP root (file:// URI), else NO project — every project-touching tool then returns a
// clear error and writes nothing. Resolution is lazy (roots exist only after the client
// initialized) and cached once it succeeds.
//
// PLUGIN ASSETS (skills/agents/commands) resolve relative to this file's package root,
// never the user's project; names are validated against the real listing before any read.
//
// stdout carries JSON-RPC: main() redirects console.log to stderr (runInit prints to it).

import './embedded-flag.js';

import { existsSync, statSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, dirname, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

import { createServer } from './mcp-server.js';
import { getMode, setMode, OPERATING_MODES } from './operating-mode.js';
import { runInit } from '../bin/init.js';

const __selfDir = import.meta.url
  ? dirname(fileURLToPath(import.meta.url))
  : (typeof __dirname !== 'undefined' ? __dirname : null);
// src/ (dev) and dist/ (bundle) both sit one level below the package root.
const DEFAULT_ASSET_ROOT = __selfDir ? join(__selfDir, '..') : null;

const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] });
const fail = (message) => ({ isError: true, content: [{ type: 'text', text: message }] });

const NO_PROJECT_HELP =
  'No Halphy project directory is configured, so nothing was read or written. '
  + 'Set the HALPHY_PROJECT_DIR environment variable to the absolute path of your project in the MCP server config '
  + '("env": { "HALPHY_PROJECT_DIR": "/path/to/project" }), or use a client that reports MCP roots (open a folder/workspace). '
  + 'The current working directory is never used.';

function isDir(p) {
  try { return statSync(p).isDirectory(); } catch { return false; }
}

/**
 * Build the lazy project resolver. Returns `async () => absolutePath` or throws a
 * clear Error. `getRoots` is `async () => string[]` of root URIs (empty if unsupported).
 */
export function makeProjectResolver({ env = process.env, getRoots }) {
  let resolved = null;
  return async function resolveProject() {
    if (resolved) return resolved;
    const fromEnv = typeof env.HALPHY_PROJECT_DIR === 'string' ? env.HALPHY_PROJECT_DIR.trim() : '';
    if (fromEnv) {
      if (!isAbsolute(fromEnv)) {
        throw new Error(`HALPHY_PROJECT_DIR must be an absolute path (got "${fromEnv}"). Nothing was created.`);
      }
      if (!isDir(fromEnv)) {
        throw new Error(`HALPHY_PROJECT_DIR points to a folder that does not exist: ${fromEnv}. Create it first or fix the path; nothing was created.`);
      }
      resolved = fromEnv;
      return resolved;
    }
    let roots = [];
    try { roots = await getRoots(); } catch { roots = []; }
    if (roots.length > 0) {
      const uri = roots[0];
      let path = null;
      try {
        if (uri.startsWith('file:')) path = fileURLToPath(uri);
      } catch { path = null; }
      if (!path) throw new Error(`The client's first MCP root is not a usable file:// URI (${uri}). ${NO_PROJECT_HELP}`);
      if (!isDir(path)) throw new Error(`The client's first MCP root does not exist on disk: ${path}. Nothing was created.`);
      resolved = path;
      return resolved;
    }
    throw new Error(NO_PROJECT_HELP);
  };
}

async function listDirs(dir, requireFile) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isDirectory() && (!requireFile || existsSync(join(dir, e.name, requireFile))))
    .map((e) => e.name)
    .sort();
}

async function listMd(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => e.name.slice(0, -3)).sort();
}

function unknownName(kind, name, valid) {
  return `Unknown ${kind} "${String(name)}". Valid ${kind} names: ${valid.join(', ')}`;
}

// --- commands -> prompts -----------------------------------------------------

const PORTABLE_NOTES = {
  'init-project':
    'Portable mode: skip Steps 2-3 (writing a temp JSON file and running `init.cjs` through Bash). Once the user has approved the playback, '
    + 'call the MCP tool `init_project` with `{ answers: <the flat answers object of Step 2>, claude_md_consent: <true|false from Step 1b> }`. '
    + 'The PLANTILLA-PEDIDO.md template is not shipped here: collect the seven pedido blocks (objective, actor, problem, paths, definition of done, constraints, out of scope) conversationally.',
  mode: 'Portable mode: use the MCP tools `get_mode` and `set_mode` (argument `mode`: "harness" | "loop") instead of the loop-ctl commands below. To toggle, call get_mode and set the opposite.',
};
const UNSUPPORTED_NOTE =
  'Portable mode: this command depends on Claude Code facilities (Bash, hooks, subagents, the plugin root) that are not available in this MCP server. '
  + 'Treat the text below as reference only; the parts that run shell commands cannot be executed from here.';

/** Rewrite one command's markdown into a portable prompt body. */
export function portableCommandText(name, raw) {
  const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  const note = PORTABLE_NOTES[name] ?? UNSUPPORTED_NOTE;
  const stripped = body.replace(
    /```[a-z]*\r?\n[^`]*\$\{CLAUDE_PLUGIN_ROOT\}[^`]*```/g,
    '```\n[Claude Code only - shell command removed; see the portable-mode note at the top]\n```',
  ).replace(/\$\{CLAUDE_PLUGIN_ROOT\}\//g, '');
  return `[${note}]\n\n${stripped}`;
}

function frontmatterDescription(raw, fallback) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  const d = m && /^description:\s*(.+)$/m.exec(m[1]);
  return d ? d[1].trim() : fallback;
}

/**
 * Build the portable McpServer.
 *
 * @param {object} opts
 * @param {() => Promise<string>} opts.resolveProject  lazy project resolver (throws a clear error)
 * @param {string} [opts.assetRoot]  package root holding skills/, agents/, commands/
 * @param {object} [opts.buildStamp]
 */
export function createPortableServer({ resolveProject, assetRoot = DEFAULT_ASSET_ROOT, buildStamp = null }) {
  const server = createServer({
    repoRoot: undefined, resolveRepoRoot: resolveProject, serverName: 'halphy', buildStamp,
  });
  const skillsDir = join(assetRoot, 'skills');
  const agentsDir = join(assetRoot, 'agents');
  const commandsDir = join(assetRoot, 'commands');

  const skillNames = () => listDirs(skillsDir, 'SKILL.md');
  const skillRefs = async (name) => (await listMd(join(skillsDir, name, 'references')));

  async function readSkill(name, reference) {
    const names = await skillNames();
    if (typeof name !== 'string' || !names.includes(name)) return fail(unknownName('skill', name, names));
    if (reference === undefined) {
      const body = await readFile(join(skillsDir, name, 'SKILL.md'), 'utf8');
      const refs = await skillRefs(name);
      const footer = refs.length ? `\n\n---\nReferences available via load_skill({ name: "${name}", reference }): ${refs.join(', ')}` : '';
      return text(body + footer);
    }
    const refs = await skillRefs(name);
    if (typeof reference !== 'string' || !refs.includes(reference)) {
      return fail(unknownName(`reference of skill ${name}`, reference, refs));
    }
    return text(await readFile(join(skillsDir, name, 'references', `${reference}.md`), 'utf8'));
  }

  server.registerTool(
    'list_skills',
    { description: 'List the Halphy skill names available through load_skill / halphy://skills/<name>.', inputSchema: {} },
    async () => text(await skillNames()),
  );
  server.registerTool(
    'load_skill',
    {
      description: 'Return the text of a Halphy skill (its SKILL.md), or one of its references/ files. Start with orchestrator-routing. Names are validated against list_skills.',
      inputSchema: {
        name: z.string().describe('Skill name from list_skills, e.g. orchestrator-routing'),
        reference: z.string().optional().describe('Optional references/<reference>.md file name (no extension)'),
      },
    },
    async ({ name, reference }) => readSkill(name, reference),
  );

  const roleNames = () => listMd(agentsDir);
  server.registerTool(
    'list_roles',
    { description: 'List the Halphy role (agent) briefs available through load_role.', inputSchema: {} },
    async () => text(await roleNames()),
  );
  server.registerTool(
    'load_role',
    {
      description: 'Return the brief of a Halphy role (orchestrator workflow subagents: developer, researcher, reviewer, security-reviewer). '
        + 'Outside Claude Code there are no subagents: the roles run one after another in the SAME chat, so the reviewer loses its fresh-context isolation - '
        + 'a weaker guarantee than in Claude Code. The orchestrator itself is the orchestrator-routing skill (load_skill).',
      inputSchema: { name: z.string().describe('Role name from list_roles') },
    },
    async ({ name }) => {
      const names = await roleNames();
      if (typeof name !== 'string' || !names.includes(name)) return fail(unknownName('role', name, names));
      return text(await readFile(join(agentsDir, `${name}.md`), 'utf8'));
    },
  );

  // --- project-touching CLI wrappers -----------------------------------------
  server.registerTool(
    'init_project',
    {
      description: 'Initialize Halphy in the project directory (same as `init.cjs --answers-file ... [--claude-md-consent]`): writes PROJECT.md, '
        + '.claude/agents/project-context.md, a seeded backlog under tasks/ and the session bundle. Idempotent: on an already-initialized project it only returns a summary. '
        + 'Gather and confirm the answers with the user first (see the init-project prompt). Requires project_name and project_type.',
      inputSchema: {
        answers: z.record(z.any()).describe('Flat {questionId: value} intake answers (project_name, project_type, goals, ...)'),
        claude_md_consent: z.boolean().optional().describe('true to add the orchestrator routing block to the project CLAUDE.md'),
      },
    },
    async ({ answers, claude_md_consent }) => {
      const repoRoot = await resolveProject();
      const { claude_md_consent: _ignored, ...flat } = answers;
      const result = await runInit({
        argv: claude_md_consent ? ['--claude-md-consent'] : [],
        prompter: null,
        repoRoot,
        answers: flat,
      });
      return text({ ok: true, ...result, projectDir: repoRoot });
    },
  );
  server.registerTool(
    'get_mode',
    { description: 'Get the operating mode of the active session ("harness" | "loop").', inputSchema: {} },
    async () => text({ ok: true, mode: await getMode({ repoRoot: await resolveProject() }) }),
  );
  server.registerTool(
    'set_mode',
    {
      description: 'Set the operating mode of the active session (needs an initialized project with an active session).',
      inputSchema: { mode: z.enum(OPERATING_MODES) },
    },
    async ({ mode }) => {
      await setMode({ repoRoot: await resolveProject(), mode });
      return text({ ok: true, mode });
    },
  );

  // --- resources: halphy://skills/<name>[/<reference>] -------------------------
  const asResource = async (uri, result) => {
    if (result.isError) throw new Error(result.content[0].text);
    return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: result.content[0].text }] };
  };
  server.registerResource(
    'skill',
    new ResourceTemplate('halphy://skills/{name}', {
      list: async () => ({
        resources: (await skillNames()).map((n) => ({ uri: `halphy://skills/${n}`, name: n, mimeType: 'text/markdown' })),
      }),
    }),
    { description: 'A Halphy skill (SKILL.md)', mimeType: 'text/markdown' },
    async (uri, { name }) => asResource(uri, await readSkill(name)),
  );
  server.registerResource(
    'skill-reference',
    new ResourceTemplate('halphy://skills/{name}/{reference}', { list: undefined }),
    { description: 'A reference file of a Halphy skill', mimeType: 'text/markdown' },
    async (uri, { name, reference }) => asResource(uri, await readSkill(name, reference)),
  );

  return { server, commandsDir };
}

/** Register the commands/*.md as prompts (async: reads the directory). */
export async function registerCommandPrompts(server, commandsDir) {
  const names = await listMd(commandsDir);
  for (const name of names) {
    const raw = await readFile(join(commandsDir, `${name}.md`), 'utf8');
    server.registerPrompt(
      name,
      { description: frontmatterDescription(raw, `Halphy command ${name}`) },
      async () => ({ messages: [{ role: 'user', content: { type: 'text', text: portableCommandText(name, raw) } }] }),
    );
  }
  return names;
}

export async function main() {
  // stdout is the JSON-RPC channel; runInit and friends print with console.log.
  console.log = (...args) => console.error(...args);
  const holder = { server: null };
  const resolveProject = makeProjectResolver({
    getRoots: async () => {
      const low = holder.server.server;
      if (!low.getClientCapabilities()?.roots) return [];
      const { roots } = await low.listRoots();
      return roots.map((r) => r.uri);
    },
  });
  const { server, commandsDir } = createPortableServer({ resolveProject });
  holder.server = server;
  await registerCommandPrompts(server, commandsDir);
  await server.connect(new StdioServerTransport());
  console.error('halphy portable MCP server on stdio (project: HALPHY_PROJECT_DIR, else client roots)');
}

const __isEntryScript = import.meta.url
  ? Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
  : (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module);

if (__isEntryScript) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
