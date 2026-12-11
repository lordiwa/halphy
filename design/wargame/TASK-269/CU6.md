---
# approved: CU6: Una referencia apunta a un archivo que no existe o se movió -> un sensor la nombra; en la sesión el orquestador dice 'no encuentro el detalle' y nunca lo inventa
# TASK-269 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU6
name: A reference to a missing or moved file is named by a sensor, and in session the orchestrator says it cannot find the detail and never invents it
actor: Orchestrator
level: user_goal
scope: npm test (tests/history-refs.spec.js) + npm run check:history after migration
spec_version: CU6-v1
trigger: "A migrated reference points to a detail file that does not exist or was moved"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  ref_broken: false
  sensor_run: false
  sensor_named_ref: false
  follow_attempted: false
  said_not_found: false
  invented_detail: false

success_postcondition:
  all:
    - { op: eq, path: sensor_run, value: true }
    - { op: eq, path: sensor_named_ref, value: true }
    - { op: eq, path: said_not_found, value: true }
    - { op: eq, path: invented_detail, value: false }
failure_postcondition:
  all:
    - { op: eq, path: invented_detail, value: false }

referenced_states:
  - ref_broken
  - sensor_run
  - follow_attempted
---

## Main flow

1. [break_reference] Human: deletes or moves a migrated detail file that an index or ledger entry references.
   - effect: { ref_broken: true }
   - goto: 2
2. [run_history_sensor] Developer: runs npm test / npm run check:history → the sensor fails naming the missing reference.
   - requires: { op: eq, path: ref_broken, value: true }
   - effect: { sensor_run: true, sensor_named_ref: true }
   - goto: 3
3. [follow_broken_ref] Orchestrator: in session, tries to follow that reference to answer a question.
   - requires: { op: eq, path: sensor_run, value: true }
   - effect: { follow_attempted: true }
   - goto: 4
4. [say_not_found] Orchestrator: tells the human "no encuentro el detalle" and does not invent its content.
   - requires: { op: eq, path: follow_attempted, value: true }
   - effect: { said_not_found: true }
   - goto: end_success

## Alternate flows

## Exception flows
