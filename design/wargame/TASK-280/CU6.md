---
# approved: CU6: `Authorization: Bearer` or bare `Bearer` with <v> alone on the next line (LF or CRLF) -> the credential is masked; a next line that does not look like a credential (`The header was empty.`) reads as it does today.
# TASK-280 wargaming (Wrecker). Derived from the approved case text, not from the code. <v> = abc123def456ghi789.
id: CU6
name: A credential alone on the line after Authorization Bearer or bare Bearer is masked
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU6-v1
trigger: "A framework bug report is filed with Authorization: Bearer or bare Bearer at the end of a line"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  next_line: none_yet
  scrubbed: false
  credential_visible: false
  next_line_as_today: true

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: credential_visible, value: false }
    - { op: eq, path: next_line_as_today, value: true }
failure_postcondition:
  all:
    - { op: eq, path: credential_visible, value: true }

referenced_states:
  - next_line
  - scrubbed
---

## Main flow

1. [file_report_authorization_bearer_then_credential_lf] Reporter: files a report containing `Authorization: Bearer` with <v> alone on the next line (LF).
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

- 1a. condition: the line break is CRLF
  - anchor: 1
  - 1a1. [file_report_authorization_bearer_then_credential_crlf] Reporter: files a report containing `Authorization: Bearer` with <v> alone on the next line (CRLF).
    - effect: { next_line: credential, credential_visible: true }
    - goto: 2
- 1b. condition: the line holds bare `Bearer`
  - anchor: 1
  - 1b1. [file_report_bare_bearer_then_credential] Reporter: files a report containing bare `Bearer` with <v> alone on the next line (LF or CRLF).
    - effect: { next_line: credential, credential_visible: true }
    - goto: 2
- 1c. condition: the next line does not look like a credential
  - anchor: 1
  - 1c1. [file_report_then_ordinary_sentence] Reporter: files a report containing `Authorization: Bearer` or bare `Bearer` followed by the line `The header was empty.`.
    - effect: { next_line: not_credential }
    - goto: 1c2
  - 1c2. [scrub_report_keeps_next_line] Scrubber: scrubs the report → the next line reads as it does today.
    - effect: { scrubbed: true, next_line_as_today: true }
    - goto: 3
