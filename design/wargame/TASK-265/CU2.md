---
# approved: CU2: A secret-named key has an empty value such as `undefined`, `null`, `expired`, `none` or empty, as in `token: undefined` -> it stays as written.
# TASK-265 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: An empty value after a secret-named key stays as written
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU2-v1
trigger: "A framework bug report is filed with a secret-named key whose value is empty"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  empty_value_kind: none_yet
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
  - empty_value_kind
  - scrubbed
---

## Main flow

1. [file_report_with_placeholder_word] Reporter: files a report containing `token: undefined` (or `null`, `expired`, `none`).
   - effect: { empty_value_kind: placeholder_word }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the key and its empty value stay as written.
   - requires: { any: [ { op: eq, path: empty_value_kind, value: placeholder_word }, { op: eq, path: empty_value_kind, value: empty } ] }
   - effect: { scrubbed: true, stays_as_written: true }
   - goto: 3
3. [read_report] Maintainer: reads the report and sees the empty value as written.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the value after the secret-named key is empty (nothing after it)
  - anchor: 1
  - 1a1. [file_report_with_empty_value] Reporter: files a report containing `token:` with nothing after it.
    - effect: { empty_value_kind: empty }
    - goto: 2
