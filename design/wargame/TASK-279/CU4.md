---
# approved: CU4: A report line has an earlier unclosed quote: `Bearer secret:"Bearer token client_secret: "hunter2hunter2"` -> `hunter2hunter2` does not appear in the scrubbed text (R5-R-1).
# TASK-279 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU4
name: A secret after an earlier unclosed quote on the line is masked
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU4-v1
trigger: "A framework bug report is filed with a line that has an earlier unclosed quote before a secret"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  line_filed: false
  scrubbed: false
  secret_visible: true

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: secret_visible, value: false }
failure_postcondition:
  all:
    - { op: eq, path: secret_visible, value: true }

referenced_states:
  - line_filed
  - scrubbed
---

## Main flow

1. [file_report_unclosed_quote_line] Reporter: files a report containing the line `Bearer secret:"Bearer token client_secret: "hunter2hunter2"`.
   - effect: { line_filed: true }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → `hunter2hunter2` does not appear in the scrubbed text.
   - requires: { op: eq, path: line_filed, value: true }
   - effect: { scrubbed: true, secret_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the published report and does not find `hunter2hunter2`.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success
