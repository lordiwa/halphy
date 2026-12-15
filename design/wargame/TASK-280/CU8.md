---
# approved: CU8: One blank line before the value: `Bearer token\n\n<v>`, the CRLF form, and `Authorization: Bearer\n\n<v>` -> the credential is masked; a non-credential line after the blank line stays as written.
# TASK-280 wargaming (Wrecker). Derived from the approved case text, not from the code. <v> = abc123def456ghi789.
id: CU8
name: A credential after one blank line is masked and an ordinary line stays
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU8-v1
trigger: "A framework bug report is filed with one blank line between a Bearer phrase and the next line"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  line_after_blank: none_yet
  scrubbed: false
  credential_visible: false
  line_as_written: true

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: credential_visible, value: false }
    - { op: eq, path: line_as_written, value: true }
failure_postcondition:
  all:
    - { op: eq, path: credential_visible, value: true }

referenced_states:
  - line_after_blank
  - scrubbed
---

## Main flow

1. [file_report_bearer_token_blank_line_credential_lf] Reporter: files a report containing `Bearer token\n\n<v>`.
   - effect: { line_after_blank: credential, credential_visible: true }
   - goto: 2
2. [scrub_report_masks_credential] Scrubber: scrubs the report → the credential is masked.
   - requires: { op: eq, path: line_after_blank, value: credential }
   - effect: { scrubbed: true, credential_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the published report.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the line breaks are CRLF
  - anchor: 1
  - 1a1. [file_report_bearer_token_blank_line_credential_crlf] Reporter: files a report containing `Bearer token`, a blank line and <v>, with CRLF line breaks.
    - effect: { line_after_blank: credential, credential_visible: true }
    - goto: 2
- 1b. condition: the phrase is `Authorization: Bearer`
  - anchor: 1
  - 1b1. [file_report_authorization_bearer_blank_line_credential] Reporter: files a report containing `Authorization: Bearer\n\n<v>`.
    - effect: { line_after_blank: credential, credential_visible: true }
    - goto: 2
- 1c. condition: the line after the blank line is not a credential
  - anchor: 1
  - 1c1. [file_report_blank_line_ordinary_line] Reporter: files a report with a Bearer phrase, one blank line and a non-credential line.
    - effect: { line_after_blank: not_credential }
    - goto: 1c2
  - 1c2. [scrub_report_keeps_line] Scrubber: scrubs the report → the non-credential line stays as written.
    - effect: { scrubbed: true, line_as_written: true }
    - goto: 3
