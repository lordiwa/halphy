---
# approved: CU4: A report contains a `_key` name that isn't a credential, such as `sort_key=name&order=asc` in a URL or `PRIMARY_KEY=id` -> it stays as written.
# TASK-265 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU4
name: A non-credential _key name and its value stay as written
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU4-v1
trigger: "A framework bug report is filed with a non-credential _key name in it"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  key_form: none_yet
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
  - key_form
  - scrubbed
---

## Main flow

1. [file_report_with_url_sort_key] Reporter: files a report containing a URL with `sort_key=name&order=asc`.
   - effect: { key_form: url_query }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the `_key` name and its value stay as written.
   - requires: { any: [ { op: eq, path: key_form, value: url_query }, { op: eq, path: key_form, value: env_assignment } ] }
   - effect: { scrubbed: true, stays_as_written: true }
   - goto: 3
3. [read_report] Maintainer: reads the report and sees the `_key` text as written.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the non-credential key is an environment-style assignment
  - anchor: 1
  - 1a1. [file_report_with_primary_key] Reporter: files a report containing `PRIMARY_KEY=id`.
    - effect: { key_form: env_assignment }
    - goto: 2
