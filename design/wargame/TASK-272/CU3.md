---
# approved: CU3: El núcleo vuelve a cargar al arrancar un archivo de docs/rules/ mediante @import -> un sensor del fast tier falla nombrando el import
# TASK-272 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: An @import of a docs/rules file from the core makes the fast-tier sensor fail naming the import
actor: Developer
level: user_goal
scope: fast-tier sensor (npm test)
spec_version: CU3-v1
trigger: "Someone adds an @-import of a rules file to the CLAUDE.md core"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  import_added: false
  sensor_run: false
  sensor_failed: false
  import_named: false

success_postcondition:
  all:
    - { op: eq, path: sensor_run, value: true }
    - { op: eq, path: sensor_failed, value: true }
    - { op: eq, path: import_named, value: true }
failure_postcondition:
  all:
    - { op: eq, path: sensor_run, value: true }
    - { op: eq, path: sensor_failed, value: false }

referenced_states:
  - import_added
---

## Main flow

1. [add_import] Developer: adds an @-import of a docs/rules/ file to the CLAUDE.md core.
   - effect: { import_added: true }
   - goto: 2
2. [run_fast_tier] Developer: runs npm test -> the sensor fails, naming the import.
   - requires: { op: eq, path: import_added, value: true }
   - effect: { sensor_run: true, sensor_failed: true, import_named: true }
   - goto: end_success

## Alternate flows

## Exception flows
