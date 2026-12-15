---
# approved: CU4: `Bearer token is: <v>` or `Bearer token was: <v>` -> the credential is masked; `Bearer token is: required` stays as written.
# TASK-280 wargaming (Wrecker). Derived from the approved case text, not from the code. <v> = abc123def456ghi789.
id: CU4
name: A credential after is-colon or was-colon is masked and prose stays
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU4-v1
trigger: "A framework bug report is filed with Bearer token is: or was: before a value"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  value_kind: none_yet
  scrubbed: false
  credential_visible: false
  prose_as_written: true

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: credential_visible, value: false }
    - { op: eq, path: prose_as_written, value: true }
failure_postcondition:
  all:
    - { op: eq, path: credential_visible, value: true }

referenced_states:
  - value_kind
  - scrubbed
---

## Main flow

1. [file_report_is_colon_credential] Reporter: files a report containing `Bearer token is: <v>`.
   - effect: { value_kind: credential, credential_visible: true }
   - goto: 2
2. [scrub_report_masks_credential] Scrubber: scrubs the report → the credential is masked.
   - requires: { op: eq, path: value_kind, value: credential }
   - effect: { scrubbed: true, credential_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the published report.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the report uses `was:`
  - anchor: 1
  - 1a1. [file_report_was_colon_credential] Reporter: files a report containing `Bearer token was: <v>`.
    - effect: { value_kind: credential, credential_visible: true }
    - goto: 2
- 1b. condition: the value is the ordinary word `required`
  - anchor: 1
  - 1b1. [file_report_is_colon_required] Reporter: files a report containing `Bearer token is: required`.
    - effect: { value_kind: prose }
    - goto: 1b2
  - 1b2. [scrub_report_keeps_prose] Scrubber: scrubs the report → `Bearer token is: required` stays as written.
    - effect: { scrubbed: true, prose_as_written: true }
    - goto: 3
