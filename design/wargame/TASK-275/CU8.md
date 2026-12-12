---
# approved: CU8: TOML "PASSWORD = '''<s>'''" (también multilínea) -> todo el bloque tapado.
# TASK-275 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU8
name: TOML triple-quoted literal string value is masked whole, single-line or multi-line
actor: Reporter
level: user_goal
scope: scrubSecrets(text) in src/framework-bug-report.js (report_framework_bug body to a public GitHub repo)
spec_version: CU8-v1
trigger: "The reporter passes a bug-report body containing PASSWORD = '''<s>''' (single-line or multi-line)"
preconditions:
  - the body contains a secret value <s>

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  body_submitted: false
  block_masked: false
  block_part_visible: true

success_postcondition:
  all:
    - { op: eq, path: block_masked, value: true }
    - { op: eq, path: block_part_visible, value: false }
failure_postcondition:
  any:
    - { op: eq, path: block_part_visible, value: true }
    - { op: eq, path: block_masked, value: false }

referenced_states:
  - body_submitted
---

## Main flow

1. [submit_toml_single_line_body] Reporter: passes a body with PASSWORD = '''<s>''' on one line to scrubSecrets.
   - effect: { body_submitted: true }
   - goto: 2
2. [read_scrubbed_toml_block] Reporter: reads the scrubbed body; the whole triple-quoted block is masked.
   - requires: { op: eq, path: body_submitted, value: true }
   - effect: { block_masked: true, block_part_visible: false }
   - goto: end_success

## Alternate flows

- 1a. condition: the triple-quoted value spans several lines
  - anchor: 1
  - 1a1. [submit_toml_multiline_body] Reporter: passes a body with PASSWORD = ''' then lines of <s> then ''' to scrubSecrets.
    - effect: { body_submitted: true }
    - goto: 2
