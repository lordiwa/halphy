---
# approved: CU5: An extra word followed by is/was: `Bearer mytoken is <v>`, `Bearer mytoken was <v>` -> no part of the credential appears.
# TASK-280 wargaming (Wrecker). Derived from the approved case text, not from the code. <v> = abc123def456ghi789.
id: CU5
name: A credential after an extra word and is or was is masked whole
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU5-v1
trigger: "A framework bug report is filed with Bearer, an extra word, then is or was before the credential"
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

1. [file_report_bearer_mytoken_is] Reporter: files a report containing `Bearer mytoken is <v>`.
   - effect: { report_form: mytoken_is }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → no part of the credential appears.
   - requires: { any: [ { op: eq, path: report_form, value: mytoken_is }, { op: eq, path: report_form, value: mytoken_was } ] }
   - effect: { scrubbed: true, credential_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the published report and finds no part of the credential.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the report uses `was`
  - anchor: 1
  - 1a1. [file_report_bearer_mytoken_was] Reporter: files a report containing `Bearer mytoken was <v>`.
    - effect: { report_form: mytoken_was }
    - goto: 2
