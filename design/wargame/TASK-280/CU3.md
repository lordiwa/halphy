---
# approved: CU3: JSON-escaped line break: `{"msg":"Bearer token\n<v>"}` with a literal backslash-n (also `\r\n`) -> the credential is masked.
# TASK-280 wargaming (Wrecker). Derived from the approved case text, not from the code. <v> = abc123def456ghi789.
id: CU3
name: A credential after a JSON-escaped line break is masked
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU3-v1
trigger: "A framework bug report is filed with a JSON line holding an escaped line break before the credential"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  escaped_break: none_yet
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
  - escaped_break
  - scrubbed
---

## Main flow

1. [file_report_json_escaped_lf] Reporter: files a report containing `{"msg":"Bearer token\n<v>"}` with a literal backslash-n.
   - effect: { escaped_break: lf }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the credential is masked.
   - requires: { any: [ { op: eq, path: escaped_break, value: lf }, { op: eq, path: escaped_break, value: crlf } ] }
   - effect: { scrubbed: true, credential_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the published report and finds the credential masked.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the escaped break is a literal `\r\n`
  - anchor: 1
  - 1a1. [file_report_json_escaped_crlf] Reporter: files a report containing `{"msg":"Bearer token\r\n<v>"}` with literal backslash-r backslash-n.
    - effect: { escaped_break: crlf }
    - goto: 2
