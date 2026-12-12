---
# approved: CU4: La descripción en español de /halphy:report-framework-bug dice "abre el issue en GitHub".
# TASK-277 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU4
name: Spanish bug-report command description is fully Spanish
actor: Visitor
level: user_goal
scope: docs/
spec_version: CU4-v1
trigger: "A visitor reads the commands in Spanish"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  home_es: false
  wording_ok: false

success_postcondition:
  all:
    - { op: eq, path: home_es, value: true }
    - { op: eq, path: wording_ok, value: true }
failure_postcondition:
  all:
    - { op: eq, path: home_es, value: true }

referenced_states:
  - home_es
---

## Main flow

1. [switch_es] Visitor: switches the home to Spanish.
   - effect: { home_es: true }
   - goto: 2
2. [read_command] Visitor: reads the report-framework-bug description ending in abre el issue en GitHub.
   - requires: { op: eq, path: home_es, value: true }
   - effect: { wording_ok: true }
   - goto: end_success

## Alternate flows

## Exception flows
