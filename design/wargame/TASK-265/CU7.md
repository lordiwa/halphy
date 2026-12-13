---
# approved: CU7: (must not happen) Every secret that is masked today is still masked. Examples: `token: ghp_…`, `password: hunter2`, `API_KEY=abc123def`, `Authorization: Bearer abc.def.ghi`, and everything in the current test corpus.
# TASK-265 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU7
name: Every secret masked today is still masked
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU7-v1
trigger: "A framework bug report is filed with a secret that the current version masks"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  secret_form: none_yet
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
  - secret_form
  - scrubbed
---

## Main flow

1. [file_report_with_github_token] Reporter: files a report containing `token: ghp_…`.
   - effect: { secret_form: github_token }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the secret is masked, exactly as the current version masks it.
   - requires: { any: [ { op: eq, path: secret_form, value: github_token }, { op: eq, path: secret_form, value: password }, { op: eq, path: secret_form, value: env_key }, { op: eq, path: secret_form, value: bearer_credential }, { op: eq, path: secret_form, value: corpus_secret } ] }
   - effect: { scrubbed: true, secret_visible: false }
   - goto: 3
3. [read_report] Maintainer: reads the report and sees the secret masked.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the secret is a password value
  - anchor: 1
  - 1a1. [file_report_with_password] Reporter: files a report containing `password: hunter2`.
    - effect: { secret_form: password }
    - goto: 2
- 1b. condition: the secret is an environment-style key
  - anchor: 1
  - 1b1. [file_report_with_api_key] Reporter: files a report containing `API_KEY=abc123def`.
    - effect: { secret_form: env_key }
    - goto: 2
- 1c. condition: the secret is a bearer credential
  - anchor: 1
  - 1c1. [file_report_with_bearer_credential] Reporter: files a report containing `Authorization: Bearer abc.def.ghi`.
    - effect: { secret_form: bearer_credential }
    - goto: 2
- 1d. condition: the secret is any other input from the current test corpus that the current version masks
  - anchor: 1
  - 1d1. [file_report_with_corpus_secret] Reporter: files a report containing a secret from the current test corpus.
    - effect: { secret_form: corpus_secret }
    - goto: 2
