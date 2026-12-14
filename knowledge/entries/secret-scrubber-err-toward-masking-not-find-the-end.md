---
id: secret-scrubber-err-toward-masking-not-find-the-end
problem: >-
  A secret scrubber whose output leaves the machine tried to compute exactly
  where each secret value ends; every narrow stop rule opened a new leak
  elsewhere, and each review round's fix produced the next round's HIGH.
symptoms:
  - Each review round finds a new secret shape leaking past the previous fix
  - >-
    Stop rules at characters like & / , quote or newline leak base64 tails,
    &key= tails, next-line values or orphan PEM blocks
  - A readability exemption inside the masker lets glued secrets through
solution: >-
  Invert the rule: after a secret keyword and separator, mask to end of line (or
  the closing quote when the value opens with one); an empty value masks the
  next non-blank line, chained through dangling keys; an orphan PEM BEGIN masks
  to end of text; a final keyword-independent entropy pass masks long random
  runs. Accept over-masking on the same line. Drop exemptions unless a
  differential fuzz against every earlier version proves them, and keep the
  preview byte-identical to what is published.
tags:
  - secret-scrubber
  - redaction
  - security
  - regex
  - differential-fuzz
  - over-masking
projects:
  - halphy
source_tier: T2
created_at: '2026-12-11T00:00:00.000Z'
last_seen_at: '2026-12-11T00:00:00.000Z'
---

# A secret scrubber must err toward masking, not try to find where the secret ends

**Situation.** `report_framework_bug` publishes a scrubbed report to a public GitHub repo. For ten
review rounds the scrubber tried to compute exactly where each secret value ends (stop at `&`, `/`,
`,`, a following key, a quote, a newline). Every narrow stop rule a fresh reviewer validated opened a
new leak elsewhere (base64 `/` and `=`, `&key=` tails, next-line values, orphan PEM spacing), and each
round's fix produced the next round's HIGH.

**What ended it.** Invert the rule: after a secret keyword and separator, mask to the end of the line
(or the closing quote when the value opens with one); an empty value masks the next non-blank line,
chained when that line itself ends in a dangling key; an orphan PEM BEGIN masks to the end of the
text; and a final keyword-independent entropy pass masks long random runs. Over-masking non-secret
text on the same line is the accepted cost, because the user sees the preview before confirming.

**Traps found on the way.**
- Any readability exemption inside the masker (here: GitHub URLs, round 12) is a new leak path; one
  exemption let 28.7% of base64 secrets glued after a URL through. Drop exemptions instead of
  tightening them unless a differential fuzz proves the tightened one.
- Masking to end of line can swallow a later secret key whose value is on the next line; the span
  must be extended through dangling keys (R11-H1).
- Building `dist/` inside a git worktree bakes `../../../node_modules/` paths into the bundles and
  breaks dist parity; build from the repo root (R11-H2).

**How to apply.** For any scrubber or redactor whose output leaves the machine: default to masking
whole lines/blocks, verify with a differential fuzz against every earlier version (nothing an older
version masked may leak), and keep the preview byte-identical to what is published.
