---
# approved: CU2: A TASK-279 shape whose value is directly followed by any other character outside the token class: `Bearer token is <v></b>`, `<v>!`, `<v>?`, `<v>}`, `<v>|`, `<v>&`, `<v>#`, `<v>(`, `<v>…`, an ANSI reset -> the credential is masked.
# TASK-280 wargaming (Wrecker). Derived from the approved case text, not from the code. <v> = abc123def456ghi789.
id: CU2
name: A credential directly followed by a character outside the token class is masked
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU2-v1
trigger: "A framework bug report is filed with a Bearer credential glued to a following character"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  tail: none_yet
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
  - tail
  - scrubbed
---

## Main flow

1. [file_report_value_then_html_close] Reporter: files a report containing `Bearer token is <v></b>`.
   - effect: { tail: html_close }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the credential is masked.
   - requires: { any: [ { op: eq, path: tail, value: html_close }, { op: eq, path: tail, value: punctuation }, { op: eq, path: tail, value: bracket_or_symbol }, { op: eq, path: tail, value: ellipsis }, { op: eq, path: tail, value: ansi_reset } ] }
   - effect: { scrubbed: true, credential_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the published report and finds the credential masked.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the value is followed by `!` or `?`
  - anchor: 1
  - 1a1. [file_report_value_then_punctuation] Reporter: files a TASK-279 shape whose value is directly followed by `!` or `?`.
    - effect: { tail: punctuation }
    - goto: 2
- 1b. condition: the value is followed by `}`, `|`, `&`, `#` or `(`
  - anchor: 1
  - 1b1. [file_report_value_then_bracket_or_symbol] Reporter: files a TASK-279 shape whose value is directly followed by `}`, `|`, `&`, `#` or `(`.
    - effect: { tail: bracket_or_symbol }
    - goto: 2
- 1c. condition: the value is followed by `…`
  - anchor: 1
  - 1c1. [file_report_value_then_ellipsis] Reporter: files a TASK-279 shape whose value is directly followed by `…`.
    - effect: { tail: ellipsis }
    - goto: 2
- 1d. condition: the value is followed by an ANSI reset
  - anchor: 1
  - 1d1. [file_report_value_then_ansi_reset] Reporter: files a TASK-279 shape whose value is directly followed by an ANSI reset.
    - effect: { tail: ansi_reset }
    - goto: 2
