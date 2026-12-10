#!/usr/bin/env node
// src/mcp-portable.js
// TASK-263 — the PORTABLE Halphy MCP server: use Halphy from any MCP client
// (Claude Desktop, Cursor, ...), not only as a Claude Code plugin.
//
// It REUSES createServer (src/mcp-server.js: task tools, kb_lookup, ...) and adds,
// on top, what Claude Code gets from commands/, skills/, agents/ and Bash:
//   - tools: init_project, get_mode, set_mode, pack_plan, pack_apply, report_framework_bug (the CLIs the commands run via Bash),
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
// PACKS + BUG REPORTS (TASK-264): pack_plan / pack_apply drive bin/pack-ctl.js#run in-process
// (reconcile-plan / reconcile-apply; assimilate is out of scope), and report_framework_bug drives
// src/framework-bug-report.js behind a two-step preview/confirm gate (see its handler).
//
// PLUGIN ASSETS (skills/agents/commands) resolve relative to this file's package root,
// never the user's project; names are validated against the real listing before any read.
//
// stdout carries JSON-RPC: main() redirects console.log to stderr (runInit prints to it).

import './embedded-flag.js';

import { createHash } from 'node:crypto';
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
import { run as packRun } from '../bin/pack-ctl.js';
import { skillsDirEscapes } from './pack-apply.js';
import {
  scrubSecrets, collectContext, buildIssueBody, fileFrameworkBug, DEFAULT_REPO,
} from './framework-bug-report.js';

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
  'design-pack':
    'Portable mode: use the MCP tools instead of the pack-ctl shell commands. `pack_plan` replaces Steps 2-3 (read-only: it returns the plan; there is no separate resolve tool), '
    + 'and `pack_apply` replaces Step 4 (it applies the same plan and is idempotent). Both need an initialized project (init_project first). '
    + 'Steps 1 and 5 work from the tool results. Not available here: the assimilate-current-project skill (so a skill listed as needing adoption cannot be vendored from this server) '
    + 'and the Step 6 offer to run external installers (Bash is unavailable): only print those commands for the user to run themselves.',
  'report-framework-bug':
    'Portable mode: use the MCP tool `report_framework_bug` instead of the report-framework-bug.cjs shell command (Step 2). It has two steps and never files by itself: '
    + 'first call it with the fields and WITHOUT confirm, show the user the returned scrubbed title and body, and only after the user explicitly approves that exact text '
    + 'call it again with the same fields plus `confirm: true` and the returned `preview_id`. If the content changed in between it is rejected and you must preview again. '
    + 'The outcome is the issue URL, or the local file path under <project>/.claude/framework-bug-reports/ plus the actual reason gh was not used.',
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
 * @param {function} [opts.ghRunner]  spawnSync-compatible stub for `gh` (tests ONLY; default = the real gh)
 */
export function createPortableServer({
  resolveProject, assetRoot = DEFAULT_ASSET_ROOT, buildStamp = null, ghRunner = undefined,
}) {
  const server = createServer({
    repoRoot: undefined, resolveRepoRoot: resolveProject, serverName: 'halphy', buildStamp,
    omitTools: ['mcp_build_status'],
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
        skipClaudeSettings: true, // CU11: no hooks/statusLine pointing into the npx cache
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

  // --- addon packs (TASK-264): pack-ctl reconcile-plan / reconcile-apply, in-process ----
  // Needs an initialized project (PROJECT.md holds the design profile the plan is computed
  // from). Without one: a clear error, nothing read beyond the existence check, nothing written.
  const rejectedEntries = (plan) => ((plan && plan.report) || []).filter((r) => r.unsafe);
  async function packProject() {
    const repoRoot = await resolveProject();
    if (!existsSync(join(repoRoot, 'PROJECT.md'))) {
      return { error: fail(`No PROJECT.md in ${repoRoot}: this folder is not an initialized Halphy project. Run the init_project tool first (see the init-project prompt), then retry. Nothing was written.`) };
    }
    return { repoRoot };
  }
  server.registerTool(
    'pack_plan',
    {
      description: 'Preview the addon-pack install for the project (same as `pack-ctl reconcile-plan`): which skills would be installed, removed or replaced, '
        + 'plus the MCP/plugin resources the reconciler leaves to you. Read-only: writes nothing. Needs an initialized project (init_project first).',
      inputSchema: {},
    },
    async () => {
      const { repoRoot, error } = await packProject();
      if (error) return error;
      const result = await packRun('reconcile-plan', { repoRoot });
      const rejected = rejectedEntries(result.plan);
      // N-6: plan and apply must agree - a skills dir that escapes the project is flagged here, not only refused by pack_apply.
      if (skillsDirEscapes(repoRoot)) {
        rejected.push({ id: '.claude/skills', unsafe: true, blocking: true, reason: '<project>/.claude/skills (or a parent) is a symlink/junction that resolves outside the project: pack_apply will refuse to install or remove any skill until you fix it by hand' });
      }
      return text({ ok: true, projectDir: repoRoot, ...result, rejected });
    },
  );
  server.registerTool(
    'pack_apply',
    {
      description: 'Install the addon-pack skills into the project (same as `pack-ctl reconcile-apply`): writes <project>/.claude/skills/<skill>/ and <project>/integrations.lock.json only. '
        + 'Show the user pack_plan first. Idempotent: a second run changes nothing. On failure returns isError with code/message. Needs an initialized project (init_project first).',
      inputSchema: {},
    },
    async () => {
      const { repoRoot, error } = await packProject();
      if (error) return error;
      const result = await packRun('reconcile-apply', { repoRoot });
      const rejected = rejectedEntries(result.plan);
      const payload = { projectDir: repoRoot, ...result, rejected };
      if (result.ok === false) return fail(JSON.stringify(payload));
      // Unsafe lock entries are never touched, but never skipped silently either.
      return rejected.length ? fail(JSON.stringify({ ...payload, ok: false, message: `Applied the rest of the plan, but ${rejected.length} integrations.lock.json entr${rejected.length === 1 ? 'y was' : 'ies were'} rejected as unsafe and left untouched (see "rejected"); fix the lock file by hand.` })) : text(payload);
    },
  );

  // --- framework bug report (TASK-264): preview first, file only on a matching confirm ----
  // Both steps recompute the SCRUBBED title+body from the same input; preview_id is the
  // sha256 of exactly that content, so a confirm can only publish what was previewed.
  const issuedPreviews = new Set(); // preview ids issued by THIS process: a confirm must name one of them (restart = preview again)
  const filings = new Map(); // preview_id -> { promise, done } in-flight/finished GitHub filing
  function composeReport(f, projectDir) {
    const title = scrubSecrets(f.title).replace(/\s*[\r\n]+\s*/g, ' ').trim();
    // projectDir null (no project resolved): collectContext degrades to "unknown"
    // inside its own try blocks and never falls back to the working directory.
    const context = collectContext({ pluginRoot: assetRoot, projectDir });
    const body = buildIssueBody({ ...f, title, context });
    const previewId = createHash('sha256').update(JSON.stringify([title, body])).digest('hex');
    return { title, body, previewId };
  }
  // Bounded input (TASK-264 N-4): an over-long field is rejected by the schema with a clear "at most N characters" error.
  const MAX_TITLE = 300;
  const MAX_TEXT = 20_000;
  const reportField = (what, max = MAX_TEXT) => z.string().min(1).max(max, `too long: at most ${max} characters allowed (shorten it; nothing was filed or written)`).describe(`${what} (max ${max} chars)`);
  server.registerTool(
    'report_framework_bug',
    {
      description: 'Report a bug in Halphy itself to github.com/' + DEFAULT_REPO + ' (not a project ticket). TWO STEPS. '
        + '(1) Call with the report fields and WITHOUT confirm: returns the secret-scrubbed issue title+body and a preview_id; nothing leaves the machine, nothing is written. '
        + 'Show the preview to the user. (2) Only after the user explicitly agrees to publish exactly that text, call again with the SAME fields plus confirm: true and that preview_id: '
        + 'if the content changed the call is rejected and you must preview again; otherwise it files the issue with the gh CLI and returns its URL, or, if gh is missing/unauthenticated/fails, '
        + 'saves it to <project>/.claude/framework-bug-reports/ and says where and why. Never confirm on your own.',
      inputSchema: {
        title: reportField('One-line summary of the defect', MAX_TITLE),
        observed: reportField('What actually happened'),
        expected: reportField('What should have happened'),
        steps: reportField('Numbered reproduction steps'),
        environment: reportField('OS / Halphy version / client / command'),
        severity: z.enum(['critical', 'high', 'medium', 'low']),
        evidence: z.string().max(MAX_TEXT, `too long: at most ${MAX_TEXT} characters allowed (shorten it; nothing was filed or written)`).optional().describe(`Optional verbatim error text or log snippet (max ${MAX_TEXT} chars)`),
        confirm: z.boolean().optional().describe('true ONLY after the user approved the previewed text'),
        preview_id: z.string().optional().describe('The preview_id returned by the preview call; required with confirm'),
      },
    },
    async ({ confirm, preview_id, ...fields }) => {
      let projectDir = null;
      try { projectDir = await resolveProject(); } catch { projectDir = null; }
      const { title, body, previewId } = composeReport(fields, projectDir);
      if (!title) return fail('The title is empty after cleaning; give the bug a one-line title. Nothing was filed or written.');

      if (confirm !== true) {
        issuedPreviews.add(previewId);
        return text({
          mode: 'preview', filed: false, repo: DEFAULT_REPO, preview_id: previewId, title, body,
          next: 'Nothing was sent or written. Show this to the user; only if they approve publishing exactly this text, call report_framework_bug again with the same fields, confirm: true and this preview_id.',
        });
      }
      if (!preview_id) return fail('confirm requires the preview_id from a preview call (call without confirm first). Nothing was filed or written.');
      if (preview_id !== previewId) {
        return fail('Rejected: the report content differs from the one that was previewed (fields or context changed). Nothing was filed or written. Call report_framework_bug again WITHOUT confirm to get a new preview and ask the user to approve it.');
      }
      if (!issuedPreviews.has(previewId)) {
        return fail('Rejected: this server process never issued that preview (it was restarted, or the id was not obtained from a preview call). Nothing was filed or written. Call report_framework_bug WITHOUT confirm to get a preview, and ask the user to approve it.');
      }
      // Concurrent identical confirms share ONE filing (the marker is set before the first await);
      // after a GitHub success a repeated confirm returns that URL instead of opening a second issue.
      const existing = filings.get(previewId);
      if (existing) {
        const out = await existing.promise;
        return existing.done && out.data ? text({ ...out.data, already_filed: true }) : out.response;
      }
      const entry = { done: false, promise: null };
      entry.promise = (async () => {
        try {
          return await fileOnce({ title, body, projectDir });
        } finally {
          entry.done = true;
        }
      })();
      filings.set(previewId, entry);
      const out = await entry.promise;
      if (!out.data) filings.delete(previewId); // not filed on GitHub: a later confirm may retry
      return out.response;
    },
  );

  async function fileOnce({ title, body, projectDir }) {
    let result;
    try {
      result = await fileFrameworkBug({
        title, body, pluginRoot: assetRoot, repo: DEFAULT_REPO,
        projectDir: projectDir ?? '<no-project>',
        runner: ghRunner,
        // With no project the report must not land anywhere: the writer is a no-op and handled below.
        ...(projectDir ? {} : { fallbackWriter: () => {} }),
      });
    } catch (err) {
      return { response: fail(`Could not file or save the report: ${scrubSecrets(String(err?.message ?? err))}. Nothing was published.`) };
    }
    if (result.filed === 'github') {
      const data = { mode: 'filed', filed: true, destination: 'github', url: result.url, repo: DEFAULT_REPO };
      return { response: text(data), data };
    }
    const reason = scrubSecrets(String(result.reason ?? 'unknown'));
    const maybe = /MAY have been created/.test(reason)
      ? ` WARNING: the issue may already exist on GitHub - check https://github.com/${DEFAULT_REPO}/issues before filing it again.` : '';
    if (!projectDir) {
      return { response: fail(`Could not file on GitHub (${reason}) and there is no resolved project to save the report in, so nothing was written.${maybe} `
        + `Set HALPHY_PROJECT_DIR or fix gh (\`gh auth login\`) and retry. The report, to file by hand: title: ${title}\n\n${body}`) };
    }
    return {
      response: text({
        mode: 'saved_locally', filed: false, destination: 'local', path: result.path, reason,
        next: `To file it manually: gh issue create --repo ${DEFAULT_REPO} --title "<title>" --body-file "${result.path}".${maybe}`,
      }),
    };
  }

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
