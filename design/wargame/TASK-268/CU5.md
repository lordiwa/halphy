---
# approved: CU5: El proyecto llega a 500 tickets y miles de decisiones -> el índice raíz no pasa de su tope (lo viejo se enrolla por período); el sensor de TASK-267 falla si el arranque crece con el proyecto
# TASK-268 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU5
name: At 500 tickets and thousands of decisions the root index stays within its cap by rolling old entries into periods; the TASK-267 sensor fails if startup grows with the project
actor: Orchestrator
level: user_goal
scope: src/history-store.js roll-up + npm run check:context-budget
spec_version: CU5-v1
trigger: "The project has reached 500 tickets and thousands of recorded decisions"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4
  injects: 4

initial_world:
  project_large: false
  rolled_up: false
  root_within_cap: false
  startup_grows: false
  sensor_run: false
  sensor_failed: false

success_postcondition:
  all:
    - { op: eq, path: project_large, value: true }
    - { op: eq, path: rolled_up, value: true }
    - { op: eq, path: root_within_cap, value: true }
    - { op: eq, path: sensor_run, value: true }
    - { op: eq, path: sensor_failed, value: false }
failure_postcondition:
  all:
    - { op: eq, path: sensor_run, value: true }
    - { op: eq, path: startup_grows, value: true }
    - { op: eq, path: sensor_failed, value: true }

referenced_states:
  - project_large
  - rolled_up
  - startup_grows

injects:
  - name: startup_grows_with_project
    family: data
    applies_when: { op: eq, path: sensor_run, value: false }
    effect: { startup_grows: true }
---

## Main flow

1. [accumulate_history] Orchestrator: records thousands of decisions across 500 tickets.
   - effect: { project_large: true }
   - goto: 2
2. [roll_up_old_entries] System: when the root index fills, the oldest entries are condensed into their period index (one line per period).
   - requires: { op: eq, path: project_large, value: true }
   - effect: { rolled_up: true, root_within_cap: true }
   - goto: 3
3. [run_sensor_pass] Developer: runs npm run check:context-budget → the startup load does not grow with the project, PASS.
   - requires: { all: [ { op: eq, path: rolled_up, value: true }, { op: eq, path: startup_grows, value: false } ] }
   - effect: { sensor_run: true, sensor_failed: false }
   - goto: end_success

## Alternate flows

## Exception flows

- 3a. condition: the startup load grows with the project
  - anchor: 3
  - applies_when: { all: [ { op: eq, path: rolled_up, value: true }, { op: eq, path: startup_grows, value: true } ] }
  - recovery: the human fixes the source that grows and runs the sensor again
  - 3a1. [run_sensor_fail] Developer: runs npm run check:context-budget → the sensor fails naming the source that grows with the project.
    - effect: { sensor_run: true, sensor_failed: true }
    - goto: end_failure
