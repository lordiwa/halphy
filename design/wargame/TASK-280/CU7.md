---
# approved: CU7: A lone carriage return before the value: `Bearer token\r<v>`, `Bearer token:\r<v>` -> the credential is masked.
# TASK-280 wargaming (Wrecker). Derived from the approved case text, not from the code. <v> = abc123def456ghi789.
id: CU7
name: A credential after a lone carriage return is masked
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU7-v1
trigger: "A framework bug report is filed with a lone carriage return between Bearer token and the credential"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  report_form: none_yet
  scrubbed: false
  credential_visible: true

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: credential_visible, value: false }
failure_postcondition:
  all:
    - { op: eq, path: credential_visible, value: true }

referenced_states:
  - report_form
  - scrubbed
---

## Main flow

1. [file_report_bearer_token_cr_credential] Reporter: files a report containing `Bearer token\r<v>` (a lone carriage return).
   - effect: { report_form: token_cr }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the credential is masked.
   - requires: { any: [ { op: eq, path: report_form, value: token_cr }, { op: eq, path: report_form, value: token_colon_cr } ] }
   - effect: { scrubbed: true, credential_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the published report and finds the credential masked.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the report uses `Bearer token:` before the carriage return
  - anchor: 1
  - 1a1. [file_report_bearer_token_colon_cr_credential] Reporter: files a report containing `Bearer token:\r<v>`.
    - effect: { report_form: token_colon_cr }
    - goto: 2
