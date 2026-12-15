---
# approved: CU1: The report contains a TASK-279 shape inside JSON: `{"msg":"Bearer token is <v>"}`, `{"msg":"Bearer mytoken <v>","code":401}`, `{'error':'Authorization: Bearer invalid <v>'}` -> no part of the credential appears in the scrubbed text.
# TASK-280 wargaming (Wrecker). Derived from the approved case text, not from the code. <v> = abc123def456ghi789.
id: CU1
name: A credential on a TASK-279 shape inside JSON is masked whole
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU1-v1
trigger: "A framework bug report is filed with a Bearer credential inside a JSON line"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  report_form: none_yet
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
  - report_form
  - scrubbed
---

## Main flow

1. [file_report_json_bearer_token_is] Reporter: files a report containing `{"msg":"Bearer token is <v>"}`.
   - effect: { report_form: json_bearer_token_is }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → no part of the credential appears in the scrubbed text.
   - requires: { any: [ { op: eq, path: report_form, value: json_bearer_token_is }, { op: eq, path: report_form, value: json_bearer_mytoken_code }, { op: eq, path: report_form, value: json_single_quoted_authorization_invalid } ] }
   - effect: { scrubbed: true, credential_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the published report and finds no part of the credential.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the JSON line is `{"msg":"Bearer mytoken <v>","code":401}`
  - anchor: 1
  - 1a1. [file_report_json_bearer_mytoken_code] Reporter: files a report containing `{"msg":"Bearer mytoken <v>","code":401}`.
    - effect: { report_form: json_bearer_mytoken_code }
    - goto: 2
- 1b. condition: the JSON line is single-quoted, `{'error':'Authorization: Bearer invalid <v>'}`
  - anchor: 1
  - 1b1. [file_report_json_single_quoted_authorization_invalid] Reporter: files a report containing `{'error':'Authorization: Bearer invalid <v>'}`.
    - effect: { report_form: json_single_quoted_authorization_invalid }
    - goto: 2
