#!/usr/bin/env node
// check-context-budget (TASK-267): `npm run check:context-budget [-- --plugin-root <dir>]`.
// Prints per-source startup load, total vs cap, growth result; exits 1 on any problem
// (over cap, growth, missing/unparseable source). Consumer projects: SKILL.md is resolved from the
// repo, else from --plugin-root / CLAUDE_PLUGIN_ROOT.
import { runBudgetCheck, defaultReader, formatReport } from '../src/context-budget.js';

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const i = process.argv.indexOf('--plugin-root');
const pluginRoot = (i >= 0 && process.argv[i + 1]) || process.env.CLAUDE_PLUGIN_ROOT || null;
const r = runBudgetCheck(defaultReader(root), { pluginRead: pluginRoot ? defaultReader(pluginRoot) : null });
console.log(formatReport(r));
process.exit(r.ok ? 0 : 1);
