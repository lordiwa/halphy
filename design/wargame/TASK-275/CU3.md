---
# approved: CU3: JSON escapado dentro de un string '"{\"password\": \"<s>\"}"' -> <s> tapado.
# TASK-275 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: Escaped JSON inside a string has its password value masked
actor: Reporter
level: user_goal
scope: scrubSecrets(text) in src/framework-bug-report.js (report_framework_bug body to a public GitHub repo)
spec_version: CU3-v1
trigger: "The reporter passes a bug-report body containing escaped JSON with a password key inside a string"
preconditions:
  - the body contains a secret value <s>

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  body_submitted: false
  secret_masked: false
  secret_visible: true

success_postcondition:
  all:
    - { op: eq, path: secret_masked, value: true }
    - { op: eq, path: secret_visible, value: false }
failure_postcondition:
  any:
    - { op: eq, path: secret_visible, value: true }
    - { op: eq, path: secret_masked, value: false }

referenced_states:
  - body_submitted
---

## Main flow

1. [submit_escaped_json_body] Reporter: passes a body with an escaped JSON string whose "password" key holds <s> to scrubSecrets.
   - effect: { body_submitted: true }
   - goto: 2
2. [read_scrubbed_escaped_json] Reporter: reads the scrubbed body; <s> is masked.
   - requires: { op: eq, path: body_submitted, value: true }
   - effect: { secret_masked: true, secret_visible: false }
   - goto: end_success
