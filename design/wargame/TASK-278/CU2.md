---
# approved: CU2: The same holds after the other prose words: `Bearer header|auth|authentication|authorization|scheme <value>` and `Authorization: invalid|missing|expired|... <value>` -> the value is masked; no part of it appears.
# TASK-278 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: A credential after any other prose word is masked whole
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU2-v1
trigger: "A framework bug report is filed with a credential after a Bearer or Authorization prose word"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  prose_word: none_yet
  scrubbed: false
  value_visible: true

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: value_visible, value: false }
failure_postcondition:
  all:
    - { op: eq, path: value_visible, value: true }

referenced_states:
  - prose_word
  - scrubbed
---

## Main flow

1. [file_report_bearer_prose_word_value] Reporter: files a report containing `Bearer header abc123def456ghi789` (or auth, authentication, authorization, scheme).
   - effect: { prose_word: bearer_word }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the value is masked.
   - requires: { any: [ { op: eq, path: prose_word, value: bearer_word }, { op: eq, path: prose_word, value: authorization_word } ] }
   - effect: { scrubbed: true, value_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the report and sees no part of the value.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the value follows an Authorization prose word
  - anchor: 1
  - 1a1. [file_report_authorization_prose_word_value] Reporter: files a report containing `Authorization: invalid abc123def456ghi789` (or missing, expired, and the other Authorization prose words).
    - effect: { prose_word: authorization_word }
    - goto: 2
