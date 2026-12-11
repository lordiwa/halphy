// TASK-272: CLAUDE.md was split into a core + docs/rules/*.md. Doc-lock specs that used to slice a
// section out of CLAUDE.md read the file(s) the text now lives in. `claudeRulesText` concatenates rules
// files in order and drops only what the split ADDED (the line-1 move comment and the added `## `
// headings), so a `## Testing` / `## Workflow` slice sees the same contiguous section as before.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './repoRoot.js';

export const TESTING_FILES = ['testing-policy.md', 'dangerous-surface.md', 'test-commands.md', 'test-hygiene.md'];
export const WORKFLOW_FILES = ['workflow.md', 'wargaming.md', 'close-delivery.md', 'uat.md'];

const ADDED = /^(<!-- Moved verbatim out of CLAUDE\.md.*|## (Testing: dangerous surface|Testing: commands, suites and gates|Testing: empty-result contract and test retirement|Wargaming step \(Workflow step 6\)|Update the ticket and deliver \(Workflow step 7\)|UAT step \(Workflow step 4\)))$/;

export function claudeRulesText(files) {
  return files
    .map((f) => readFileSync(join(REPO_ROOT, 'docs', 'rules', f), 'utf8').split('\n').filter((l) => !ADDED.test(l)).join('\n'))
    .join('\n');
}
