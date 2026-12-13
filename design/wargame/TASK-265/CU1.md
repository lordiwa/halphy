---
# approved: CU1: A report contains a parser error such as `SyntaxError: Unexpected token: export` -> the word after `token:` stays visible.
# TASK-265 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU1
name: A parser error keeps the word after token visible
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU1-v1
trigger: "A framework bug report is filed with a parser error in its text"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  report_has_parser_error: false
  scrubbed: false
  word_visible: false

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: word_visible, value: true }
failure_postcondition:
  all:
    - { op: eq, path: word_visible, value: false }

referenced_states:
  - report_has_parser_error
  - scrubbed
---

## Main flow

1. [file_report_with_parser_error] Reporter: files a report containing `SyntaxError: Unexpected token: export`.
   - effect: { report_has_parser_error: true }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the word after `token:` (`export`) stays visible.
   - requires: { op: eq, path: report_has_parser_error, value: true }
   - effect: { scrubbed: true, word_visible: true }
   - goto: 3
3. [read_report] Maintainer: reads the report and sees `Unexpected token: export` as written.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success
