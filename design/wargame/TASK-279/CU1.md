---
# approved: CU1: A report contains `Authorization: Bearer invalid abc123def456ghi789` or `Bearer mytoken abc123def456ghi789` -> no part of the credential appears in the scrubbed text.
# TASK-279 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU1
name: A credential after an extra word following Bearer is masked whole
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU1-v1
trigger: "A framework bug report is filed with a credential after Bearer and one extra word"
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

1. [file_report_authorization_bearer_invalid] Reporter: files a report containing `Authorization: Bearer invalid abc123def456ghi789`.
   - effect: { report_form: authorization_bearer_invalid }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → no part of the credential appears in the scrubbed text.
   - requires: { any: [ { op: eq, path: report_form, value: authorization_bearer_invalid }, { op: eq, path: report_form, value: bearer_mytoken } ] }
   - effect: { scrubbed: true, credential_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the published report and finds no part of the credential.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the report uses the `Bearer mytoken` form
  - anchor: 1
  - 1a1. [file_report_bearer_mytoken] Reporter: files a report containing `Bearer mytoken abc123def456ghi789`.
    - effect: { report_form: bearer_mytoken }
    - goto: 2
