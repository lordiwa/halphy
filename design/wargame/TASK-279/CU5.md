---
# approved: CU5: Prose stays exactly as written: `Bearer token is required`, `Bearer token is invalid`, and `Bearer token` followed by an ordinary sentence on the next line.
# TASK-279 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU5
name: Prose after Bearer token stays exactly as written
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU5-v1
trigger: "A framework bug report is filed with a Bearer token sentence that holds no credential"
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

1. [file_report_token_is_required] Reporter: files a report containing `Bearer token is required`.
   - effect: { prose_form: is_required }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the prose stays exactly as written.
   - requires: { any: [ { op: eq, path: prose_form, value: is_required }, { op: eq, path: prose_form, value: is_invalid }, { op: eq, path: prose_form, value: sentence_on_next_line } ] }
   - effect: { scrubbed: true, stays_as_written: true }
   - goto: 3
3. [read_report] Maintainer: reads the published report and sees the prose as written.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the prose is `Bearer token is invalid`
  - anchor: 1
  - 1a1. [file_report_token_is_invalid] Reporter: files a report containing `Bearer token is invalid`.
    - effect: { prose_form: is_invalid }
    - goto: 2
- 1b. condition: `Bearer token` is followed by an ordinary sentence on the next line
  - anchor: 1
  - 1b1. [file_report_sentence_on_next_line] Reporter: files a report containing `Bearer token` followed by an ordinary sentence on the next line.
    - effect: { prose_form: sentence_on_next_line }
    - goto: 2
