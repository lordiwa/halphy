#!/usr/bin/env node
// check-context-budget (TASK-267): `npm run check:context-budget`. Prints per-source startup load,
// total vs cap, and growth result; exits 1 when over cap or when load grows with project size.
import { runBudgetCheck, defaultReader, formatReport } from '../src/context-budget.js';

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const r = runBudgetCheck(defaultReader(root));
console.log(formatReport(r));
process.exit(r.ok ? 0 : 1);
