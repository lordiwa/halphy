---
# approved: CU9: Correr la migración otra vez sobre un proyecto ya migrado -> no cambia nada y no crea duplicados
# TASK-269 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU9
name: Running the migration again on an already-migrated project changes nothing and creates no duplicates
actor: Orchestrator
level: user_goal
scope: node bin/init.js --migrate-history (second run)
spec_version: CU9-v1
trigger: "The migration is run again on a project that was already migrated"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  already_migrated: false
  rerun: false
  files_changed: 0
  duplicates: 0

success_postcondition:
  all:
    - { op: eq, path: rerun, value: true }
    - { op: eq, path: files_changed, value: 0 }
    - { op: eq, path: duplicates, value: 0 }
failure_postcondition:
  all:
    - { op: eq, path: duplicates, value: 0 }

referenced_states:
  - already_migrated
  - rerun
---

## Main flow

1. [complete_first_migration] Orchestrator: the project has been fully migrated once.
   - effect: { already_migrated: true }
   - goto: 2
2. [rerun_migration] Orchestrator: runs node bin/init.js --migrate-history again.
   - requires: { op: eq, path: already_migrated, value: true }
   - effect: { rerun: true }
   - goto: 3
3. [report_nothing_to_do] System: finds every entry already stored, writes nothing and creates no duplicate.
   - requires: { op: eq, path: rerun, value: true }
   - goto: end_success

## Alternate flows

## Exception flows
