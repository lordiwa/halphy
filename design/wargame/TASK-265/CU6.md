---
# approved: CU6: A report contains ordinary prose after `Authorization` or `bearer`, such as `Authorization: required for this endpoint` or `The bearer token was rejected` -> it stays as written.
# TASK-265 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU6
name: Ordinary prose after Authorization or bearer stays as written
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU6-v1
trigger: "A framework bug report is filed with an authorization error message in it"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  prose_form: none_yet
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
  - prose_form
  - scrubbed
---

## Main flow

1. [file_report_with_authorization_prose] Reporter: files a report containing `Authorization: required for this endpoint`.
   - effect: { prose_form: authorization }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the prose stays as written.
   - requires: { any: [ { op: eq, path: prose_form, value: authorization }, { op: eq, path: prose_form, value: bearer } ] }
   - effect: { scrubbed: true, stays_as_written: true }
   - goto: 3
3. [read_report] Maintainer: reads the report and sees the sentence as written.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the prose follows the word bearer
  - anchor: 1
  - 1a1. [file_report_with_bearer_prose] Reporter: files a report containing `The bearer token was rejected`.
    - effect: { prose_form: bearer }
    - goto: 2
