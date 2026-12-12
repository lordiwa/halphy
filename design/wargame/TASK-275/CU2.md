---
# approved: CU2: flag con espacio 'mytool --password <s>' -> <s> tapado.
# TASK-275 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: Space-separated password flag value is masked
actor: Reporter
level: user_goal
scope: scrubSecrets(text) in src/framework-bug-report.js (report_framework_bug body to a public GitHub repo)
spec_version: CU2-v1
trigger: "The reporter passes a bug-report body containing 'mytool --password <s>'"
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

1. [submit_space_flag_body] Reporter: passes a body with 'mytool --password <s>' to scrubSecrets.
   - effect: { body_submitted: true }
   - goto: 2
2. [read_scrubbed_flag_body] Reporter: reads the scrubbed body; <s> is masked.
   - requires: { op: eq, path: body_submitted, value: true }
   - effect: { secret_masked: true, secret_visible: false }
   - goto: end_success
