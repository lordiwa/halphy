---
# approved: CU3: A report contains `Bearer token` with `abc123def456ghi789` alone on the next line -> the credential is masked, as `Bearer token:` with the value on the next line already is; a next line that does not look like a credential stays as written.
# TASK-279 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: A credential alone on the line after Bearer token is masked
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU3-v3
trigger: "A framework bug report is filed with Bearer token at the end of a line"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  next_line: none_yet
  scrubbed: false
  credential_visible: false
  next_line_as_written: true

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: credential_visible, value: false }
    - { op: eq, path: next_line_as_written, value: true }
failure_postcondition:
  all:
    - { op: eq, path: credential_visible, value: true }

referenced_states:
  - next_line
  - scrubbed
---

## Main flow

1. [file_report_credential_on_next_line] Reporter: files a report containing `Bearer token` with `abc123def456ghi789` alone on the next line.
   - effect: { next_line: credential, credential_visible: true }
   - goto: 2
2. [scrub_report_masks_next_line] Scrubber: scrubs the report → the credential on the next line is masked.
   - requires: { op: eq, path: next_line, value: credential }
   - effect: { scrubbed: true, credential_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the published report.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the report uses `Bearer token:` with the value on the next line
  - anchor: 1
  - 1a1. [file_report_colon_credential_on_next_line] Reporter: files a report containing `Bearer token:` with `abc123def456ghi789` on the next line.
    - effect: { next_line: credential, credential_visible: true }
    - goto: 2
- 1b. condition: the next line does not look like a credential
  - anchor: 1
  - 1b1. [file_report_other_next_line] Reporter: files a report containing `Bearer token` followed by a next line that does not look like a credential.
    - effect: { next_line: not_credential }
    - goto: 1b2
  - 1b2. [scrub_report_keeps_next_line] Scrubber: scrubs the report → the next line stays as written.
    - effect: { scrubbed: true, next_line_as_written: true }
    - goto: 3
