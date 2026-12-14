---
# approved: CU2: A report contains `Bearer token is abc123def456ghi789` or `Bearer token was abc123def456ghi789` -> the credential is masked; only a credential-looking value (letters and digits mixed, high randomness) after is/was is masked.
# TASK-279 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: A credential after Bearer token is/was is masked, other values are not
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU2-v3
trigger: "A framework bug report is filed with a value after Bearer token is or was"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  value_kind: none_yet
  scrubbed: false
  credential_visible: false
  other_value_kept: true

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: credential_visible, value: false }
    - { op: eq, path: other_value_kept, value: true }
failure_postcondition:
  all:
    - { op: eq, path: credential_visible, value: true }

referenced_states:
  - value_kind
  - scrubbed
---

## Main flow

1. [file_report_token_is_credential] Reporter: files a report containing `Bearer token is abc123def456ghi789`.
   - effect: { value_kind: credential_looking, credential_visible: true }
   - goto: 2
2. [scrub_report_masks_credential] Scrubber: scrubs the report → the credential is masked.
   - requires: { op: eq, path: value_kind, value: credential_looking }
   - effect: { scrubbed: true, credential_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the published report.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the report uses `was` instead of `is`
  - anchor: 1
  - 1a1. [file_report_token_was_credential] Reporter: files a report containing `Bearer token was abc123def456ghi789`.
    - effect: { value_kind: credential_looking, credential_visible: true }
    - goto: 2
- 1b. condition: the value after is/was is not credential-looking
  - anchor: 1
  - 1b1. [file_report_token_is_other_value] Reporter: files a report where the value after `Bearer token is` or `Bearer token was` does not mix letters and digits with high randomness.
    - effect: { value_kind: not_credential_looking }
    - goto: 1b2
  - 1b2. [scrub_report_keeps_other_value] Scrubber: scrubs the report → the value is not masked.
    - effect: { scrubbed: true, other_value_kept: true }
    - goto: 3
