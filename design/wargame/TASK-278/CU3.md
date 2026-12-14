---
# approved: CU3: `The bearer token was rejected`, `Authorization: required for this endpoint`, `Bearer token expired`, `Authorization: error 401 unauthorized`, `Bearer token v2 is required`, `Bearer token re-issued today`, `Bearer token 2026-12-13 was rejected`, `Bearer token authentication, then retry` and `Bearer token expiration: 3600` stay exactly as written. One trailing . , ; : is ignored when judging whether a word is a credential, and ( ) / * * count as wrappers only when nothing inside is whitespace.
# TASK-278 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: Prose after Bearer or Authorization stays as written
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU3-v1
trigger: "A framework bug report is filed with an authorization message that holds no credential"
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

1. [file_report_bearer_prose] Reporter: files a report containing `The bearer token was rejected`, `Bearer token expired`, `Bearer token v2 is required`, `Bearer token re-issued today` or `Bearer token 2026-12-13 was rejected`.
   - effect: { prose_form: bearer_prose }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the sentence stays exactly as written.
   - requires: { any: [ { op: eq, path: prose_form, value: bearer_prose }, { op: eq, path: prose_form, value: authorization_prose }, { op: eq, path: prose_form, value: trailing_punctuation }, { op: eq, path: prose_form, value: spaced_wrapper } ] }
   - effect: { scrubbed: true, stays_as_written: true }
   - goto: 3
3. [read_report] Maintainer: reads the report and sees the sentence as written.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the prose follows Authorization
  - anchor: 1
  - 1a1. [file_report_authorization_prose] Reporter: files a report containing `Authorization: required for this endpoint` or `Authorization: error 401 unauthorized`.
    - effect: { prose_form: authorization_prose }
    - goto: 2
- 1b. condition: the word after the prose word ends in one trailing . , ; or :
  - anchor: 1
  - 1b1. [file_report_prose_with_trailing_punctuation] Reporter: files a report containing `Bearer token authentication, then retry` or `Bearer token expiration: 3600`.
    - effect: { prose_form: trailing_punctuation }
    - goto: 2
- 1c. condition: the text after the prose word sits in ( ) or * * with whitespace inside
  - anchor: 1
  - 1c1. [file_report_prose_in_spaced_wrapper] Reporter: files a report containing `Bearer token (see the docs for details) ok`.
    - effect: { prose_form: spaced_wrapper }
    - goto: 2
