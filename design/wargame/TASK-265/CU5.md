---
# approved: CU5: A report contains code that assigns a function call, such as `const token = getToken(req);` -> it stays as written.
# TASK-265 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU5
name: Code that assigns a function call stays as written
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU5-v1
trigger: "A framework bug report is filed with a line of code in it"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  report_has_call_assignment: false
  scrubbed: false
  stays_as_written: false

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: stays_as_written, value: true }
failure_postcondition:
  all:
    - { op: eq, path: stays_as_written, value: false }

referenced_states:
  - report_has_call_assignment
  - scrubbed
---

## Main flow

1. [file_report_with_call_assignment] Reporter: files a report containing `const token = getToken(req);`.
   - effect: { report_has_call_assignment: true }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the line of code stays as written.
   - requires: { op: eq, path: report_has_call_assignment, value: true }
   - effect: { scrubbed: true, stays_as_written: true }
   - goto: 3
3. [read_report] Maintainer: reads the report and sees `const token = getToken(req);` as written.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success
