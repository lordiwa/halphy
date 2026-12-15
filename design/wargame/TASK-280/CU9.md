---
# approved: CU9: These read exactly as they do today: `Bearer token is required`, `Bearer token is invalid`, `Bearer token is required!`, `Bearer token is invalid?`, `{"msg":"Bearer token is required"}`, `(Bearer token is missing)`, `Bearer token` followed by an ordinary sentence on the next line or after a blank line, `Bearer token is 2026-12-14!`, `Bearer token is https://example.com/a1b2c3?x=1`, `Bearer token is v1.2.3"}`.
# TASK-280 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU9
name: Ordinary Bearer prose reads exactly as it does today
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU9-v1
trigger: "A framework bug report is filed with ordinary prose about a Bearer token and no credential"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  prose_kind: none_yet
  scrubbed: false
  reads_as_today: true

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: reads_as_today, value: true }
failure_postcondition:
  all:
    - { op: eq, path: reads_as_today, value: false }

referenced_states:
  - prose_kind
  - scrubbed
---

## Main flow

1. [file_report_plain_prose] Reporter: files a report containing `Bearer token is required` or `Bearer token is invalid`.
   - effect: { prose_kind: plain }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the text reads exactly as it does today.
   - requires: { any: [ { op: eq, path: prose_kind, value: plain }, { op: eq, path: prose_kind, value: punctuated }, { op: eq, path: prose_kind, value: wrapped }, { op: eq, path: prose_kind, value: next_line_sentence }, { op: eq, path: prose_kind, value: date_url_version } ] }
   - effect: { scrubbed: true, reads_as_today: true }
   - goto: 3
3. [read_report] Maintainer: reads the published report and finds the text unchanged from today.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the prose ends in `!` or `?`
  - anchor: 1
  - 1a1. [file_report_punctuated_prose] Reporter: files a report containing `Bearer token is required!` or `Bearer token is invalid?`.
    - effect: { prose_kind: punctuated }
    - goto: 2
- 1b. condition: the prose is wrapped in JSON or parentheses
  - anchor: 1
  - 1b1. [file_report_wrapped_prose] Reporter: files a report containing `{"msg":"Bearer token is required"}` or `(Bearer token is missing)`.
    - effect: { prose_kind: wrapped }
    - goto: 2
- 1c. condition: an ordinary sentence follows `Bearer token` on the next line or after a blank line
  - anchor: 1
  - 1c1. [file_report_next_line_sentence] Reporter: files a report containing `Bearer token` followed by an ordinary sentence on the next line or after a blank line.
    - effect: { prose_kind: next_line_sentence }
    - goto: 2
- 1d. condition: the value is a date, a URL or a version
  - anchor: 1
  - 1d1. [file_report_date_url_version] Reporter: files a report containing `Bearer token is 2026-12-14!`, `Bearer token is https://example.com/a1b2c3?x=1` or `Bearer token is v1.2.3"}`.
    - effect: { prose_kind: date_url_version }
    - goto: 2
