---
# approved: CU1: A report contains `Bearer token <value>` (or another prose word per CU2) where the value is at least 10 characters, has a letter, and has a digit or symbol (`abc123def456ghi789`, `abc.def.ghi`), also as `Authorization: Bearer token <value>`, wrapped in backticks, plain/JSON-escaped/smart quotes, ( ), < >, [ ] or * *, containing : , % or non-ASCII characters, or followed by prose -> the value is masked up to the next whitespace or its matching closing wrapper; no part of it appears; the prose after it stays.
# TASK-278 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU1
name: A credential after Bearer token is masked whole
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU1-v1
trigger: "A framework bug report is filed with a Bearer token value in it"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  value_form: none_yet
  scrubbed: false
  value_visible: true
  prose_after_kept: false

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: value_visible, value: false }
    - { op: eq, path: prose_after_kept, value: true }
failure_postcondition:
  all:
    - { op: eq, path: value_visible, value: true }

referenced_states:
  - value_form
  - scrubbed
---

## Main flow

1. [file_report_bearer_token_value] Reporter: files a report containing `Bearer token abc123def456ghi789`.
   - effect: { value_form: bare }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the value is masked up to the next whitespace or its closing wrapper, and any prose after it stays.
   - requires: { any: [ { op: eq, path: value_form, value: bare }, { op: eq, path: value_form, value: authorization_header }, { op: eq, path: value_form, value: wrapped }, { op: eq, path: value_form, value: odd_chars }, { op: eq, path: value_form, value: prose_after } ] }
   - effect: { scrubbed: true, value_visible: false, prose_after_kept: true }
   - goto: 3
3. [read_report] Maintainer: reads the report and sees no part of the value.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the value follows a full Authorization header
  - anchor: 1
  - 1a1. [file_report_authorization_bearer_token_value] Reporter: files a report containing `Authorization: Bearer token abc123def456ghi789`.
    - effect: { value_form: authorization_header }
    - goto: 2
- 1b. condition: the value is wrapped in backticks, plain, JSON-escaped or smart quotes, ( ), < >, [ ] or * *
  - anchor: 1
  - 1b1. [file_report_wrapped_value] Reporter: files a report containing a wrapped value such as `Bearer token "abc123def456ghi789"`.
    - effect: { value_form: wrapped }
    - goto: 2
- 1c. condition: the value contains : , % or non-ASCII characters
  - anchor: 1
  - 1c1. [file_report_value_with_odd_chars] Reporter: files a report containing `Bearer token abc123:def456,ghi%789` or a value with a non-ASCII letter.
    - effect: { value_form: odd_chars }
    - goto: 2
- 1d. condition: prose follows the value
  - anchor: 1
  - 1d1. [file_report_value_then_prose] Reporter: files a report containing `Bearer token abc123def456ghi789 was rejected`.
    - effect: { value_form: prose_after }
    - goto: 2
