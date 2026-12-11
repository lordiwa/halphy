---
# approved: CU4: Una sección se mueve fuera del núcleo sin disparador que la apunte, o un disparador apunta a un archivo que no existe -> el mismo sensor falla nombrando la sección huérfana o el disparador roto
# TASK-272 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU4
name: An orphan section or a broken trigger makes the sensor fail naming it
actor: Developer
level: user_goal
scope: fast-tier sensor (npm test)
spec_version: CU4-v1
trigger: "Someone moves a section out of the core without a trigger, or a trigger points to a missing file"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  orphan_section: false
  broken_trigger: false
  sensor_run: false
  sensor_failed: false
  problem_named: false

success_postcondition:
  all:
    - { op: eq, path: sensor_run, value: true }
    - { op: eq, path: sensor_failed, value: true }
    - { op: eq, path: problem_named, value: true }
failure_postcondition:
  all:
    - { op: eq, path: sensor_run, value: true }
    - { op: eq, path: sensor_failed, value: false }

referenced_states:
  - orphan_section
  - broken_trigger
---

## Main flow

1. [move_section_without_trigger] Developer: moves a section out of the core with no trigger row pointing to it.
   - effect: { orphan_section: true }
   - goto: 2
2. [run_fast_tier] Developer: runs npm test -> the sensor fails naming the orphan section.
   - requires: { op: eq, path: orphan_section, value: true }
   - effect: { sensor_run: true, sensor_failed: true, problem_named: true }
   - goto: end_success

## Alternate flows

## Exception flows

- 1a. condition: a trigger points to a docs/rules/ file that does not exist
  - anchor: 1
  - recovery: the developer fixes the trigger or creates the file and runs the sensor again
  - 1a1. [point_trigger_to_missing_file] Developer: a trigger row names a file that does not exist.
    - effect: { broken_trigger: true }
    - goto: 1a2
  - 1a2. [run_fast_tier_broken] Developer: runs npm test -> the sensor fails naming the broken trigger.
    - requires: { op: eq, path: broken_trigger, value: true }
    - effect: { sensor_run: true, sensor_failed: true, problem_named: true }
    - goto: end_success
