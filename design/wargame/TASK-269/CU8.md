---
# approved: CU8: Comparar los datos de antes y después de la migración -> no se perdió ningún dato: todo lo que había sigue accesible por referencia
# TASK-269 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU8
name: Comparing data before and after the migration shows nothing was lost and everything is reachable by reference
actor: Orchestrator
level: user_goal
scope: node bin/init.js --migrate-history --compare
spec_version: CU8-v1
trigger: "The orchestrator compares the history before and after the migration"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  migrated: false
  compared: false
  all_reachable: false
  data_lost: false

success_postcondition:
  all:
    - { op: eq, path: compared, value: true }
    - { op: eq, path: all_reachable, value: true }
    - { op: eq, path: data_lost, value: false }
failure_postcondition:
  all:
    - { op: eq, path: data_lost, value: false }

referenced_states:
  - migrated
  - compared
---

## Main flow

1. [migrate_project] Orchestrator: runs the migration on the project.
   - effect: { migrated: true }
   - goto: 2
2. [compare_before_after] Orchestrator: runs --migrate-history --compare over every original source entry.
   - requires: { op: eq, path: migrated, value: true }
   - effect: { compared: true }
   - goto: 3
3. [confirm_all_reachable] System: reports every original entry reachable by reference with equal content; none lost.
   - requires: { op: eq, path: compared, value: true }
   - effect: { all_reachable: true }
   - goto: end_success

## Alternate flows

## Exception flows
