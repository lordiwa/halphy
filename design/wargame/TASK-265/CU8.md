---
# approved: CU8: (must not happen) A value that only looks like one of the exceptions is still masked. Examples: `token: nullXyz123`, `pwd: s3cret`, `sort_key=<a long random string>`, `Bearer abc123`.
# TASK-265 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU8
name: A value that only looks like an exception is still masked
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU8-v1
trigger: "A framework bug report is filed with a secret shaped like one of the exceptions"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  lookalike_form: none_yet
  scrubbed: false
  secret_visible: false

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: secret_visible, value: false }
failure_postcondition:
  all:
    - { op: eq, path: secret_visible, value: true }

referenced_states:
  - lookalike_form
  - scrubbed
---

## Main flow

1. [file_report_with_placeholder_lookalike] Reporter: files a report containing `token: nullXyz123`.
   - effect: { lookalike_form: placeholder_lookalike }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the look-alike value is masked.
   - requires: { any: [ { op: eq, path: lookalike_form, value: placeholder_lookalike }, { op: eq, path: lookalike_form, value: pwd_secret }, { op: eq, path: lookalike_form, value: random_sort_key }, { op: eq, path: lookalike_form, value: short_bearer } ] }
   - effect: { scrubbed: true, secret_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the report and sees the value masked.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: a secret after pwd that is not a path
  - anchor: 1
  - 1a1. [file_report_with_pwd_secret] Reporter: files a report containing `pwd: s3cret`.
    - effect: { lookalike_form: pwd_secret }
    - goto: 2
- 1b. condition: a long random string after a listed _key name
  - anchor: 1
  - 1b1. [file_report_with_random_sort_key] Reporter: files a report containing `sort_key=` followed by a long random string.
    - effect: { lookalike_form: random_sort_key }
    - goto: 2
- 1c. condition: a short unknown string after Bearer
  - anchor: 1
  - 1c1. [file_report_with_short_bearer] Reporter: files a report containing `Bearer abc123`.
    - effect: { lookalike_form: short_bearer }
    - goto: 2
