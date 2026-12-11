---
# approved: CU6: check:context-budget cuenta solo el núcleo de CLAUDE.md y no docs/rules/ -> la fila de CLAUDE.md baja de 30,555 a <= 6k tokens
# TASK-272 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU6
name: check:context-budget counts only the CLAUDE.md core, and its row drops to at most 6k tokens
actor: Developer
level: user_goal
scope: npm run check:context-budget
spec_version: CU6-v1
trigger: "Someone runs npm run check:context-budget after the split"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  budget_run: false
  core_counted: false
  rules_counted: false
  row_within_6k: false

success_postcondition:
  all:
    - { op: eq, path: budget_run, value: true }
    - { op: eq, path: core_counted, value: true }
    - { op: eq, path: rules_counted, value: false }
    - { op: eq, path: row_within_6k, value: true }
failure_postcondition:
  all:
    - { op: eq, path: budget_run, value: true }
    - { op: eq, path: row_within_6k, value: false }

referenced_states:
  - budget_run
---

## Main flow

1. [run_context_budget] Developer: runs npm run check:context-budget.
   - effect: { budget_run: true }
   - goto: 2
2. [read_claude_row] Developer: the CLAUDE.md row counts only the core, no docs/rules/ file, and is <= 6k tokens (was 30,555).
   - requires: { op: eq, path: budget_run, value: true }
   - effect: { core_counted: true, rules_counted: false, row_within_6k: true }
   - goto: end_success

## Alternate flows

## Exception flows
