---
# approved: CU9: YAML 'password: |' o 'password: >-' + líneas indentadas -> todas las líneas indentadas del bloque tapadas.
# TASK-275 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU9
name: YAML block scalar under a secret key has every indented line masked
actor: Reporter
level: user_goal
scope: scrubSecrets(text) in src/framework-bug-report.js (report_framework_bug body to a public GitHub repo)
spec_version: CU9-v1
trigger: "The reporter passes a bug-report body with 'password: |' or 'password: >-' followed by indented lines"
preconditions:
  - the indented lines hold a secret value

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  body_submitted: false
  all_block_lines_masked: false
  some_block_line_visible: true

success_postcondition:
  all:
    - { op: eq, path: all_block_lines_masked, value: true }
    - { op: eq, path: some_block_line_visible, value: false }
failure_postcondition:
  any:
    - { op: eq, path: some_block_line_visible, value: true }
    - { op: eq, path: all_block_lines_masked, value: false }

referenced_states:
  - body_submitted
---

## Main flow

1. [submit_yaml_literal_block_body] Reporter: passes a body with 'password: |' followed by indented lines to scrubSecrets.
   - effect: { body_submitted: true }
   - goto: 2
2. [read_scrubbed_yaml_block] Reporter: reads the scrubbed body; every indented line of the block is masked.
   - requires: { op: eq, path: body_submitted, value: true }
   - effect: { all_block_lines_masked: true, some_block_line_visible: false }
   - goto: end_success

## Alternate flows

- 1a. condition: the block uses the folded strip indicator '>-'
  - anchor: 1
  - 1a1. [submit_yaml_folded_block_body] Reporter: passes a body with 'password: >-' followed by indented lines to scrubSecrets.
    - effect: { body_submitted: true }
    - goto: 2
