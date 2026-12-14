---
# approved: CU6: Nothing masked by the TASK-278 scrubber becomes readable: the TASK-265 CU7 corpus, the existing scrubber tests, and a differential fuzz against TASK-278 (ab74955) show no newly readable secret.
# TASK-279 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU6
name: Nothing the TASK-278 scrubber masked becomes readable
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU6-v1
trigger: "A framework bug report is filed with a secret the TASK-278 scrubber masked"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  secret_source: none_yet
  scrubbed: false
  newly_readable: false
  still_masked: false

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: still_masked, value: true }
    - { op: eq, path: newly_readable, value: false }
failure_postcondition:
  all:
    - { op: eq, path: newly_readable, value: true }

referenced_states:
  - secret_source
  - scrubbed
---

## Main flow

1. [file_report_corpus_secret] Reporter: files a report containing a secret from the TASK-265 CU7 corpus, which the TASK-278 scrubber masked.
   - effect: { secret_source: cu7_corpus }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the secret is still masked; nothing masked by the TASK-278 scrubber is readable.
   - requires: { any: [ { op: eq, path: secret_source, value: cu7_corpus }, { op: eq, path: secret_source, value: existing_tests }, { op: eq, path: secret_source, value: differential_fuzz } ] }
   - effect: { scrubbed: true, still_masked: true }
   - goto: 3
3. [read_report] Maintainer: reads the published report and finds no newly readable secret.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the secret comes from the existing scrubber tests
  - anchor: 1
  - 1a1. [file_report_existing_test_secret] Reporter: files a report containing a secret the existing scrubber tests cover.
    - effect: { secret_source: existing_tests }
    - goto: 2
- 1b. condition: the secret comes from a differential fuzz against TASK-278 (ab74955)
  - anchor: 1
  - 1b1. [file_report_fuzz_secret] Reporter: files a report containing a fuzz-generated input whose secret the TASK-278 scrubber masked.
    - effect: { secret_source: differential_fuzz }
    - goto: 2
