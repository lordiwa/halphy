---
# approved: CU5: El proyecto llega a 500 tickets y miles de decisiones -> la carga de arranque no pasa de su tope; un sensor falla (nombrando qué fuente creció y cuánto) si la carga crece con el proyecto
# TASK-267 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU5
name: A project with 500 tickets and thousands of decisions keeps its startup load under the cap, and the sensor fails naming the source when it grows
actor: Developer
level: user_goal
scope: npm run check:context-budget
spec_version: CU5-v1
trigger: "The project reaches 500 tickets and thousands of decisions and someone runs npm run check:context-budget"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  project_grown: false
  sensor_run: false
  load_grows_with_project: false
  load_within_cap: false
  sensor_failed: false
  growing_source_named: false
  growth_amount_named: false

success_postcondition:
  all:
    - { op: eq, path: project_grown, value: true }
    - { op: eq, path: sensor_run, value: true }
    - { op: eq, path: load_within_cap, value: true }
    - { op: eq, path: sensor_failed, value: false }
failure_postcondition:
  all:
    - { op: eq, path: sensor_run, value: true }
    - { op: eq, path: sensor_failed, value: true }
    - { op: eq, path: growing_source_named, value: true }
    - { op: eq, path: growth_amount_named, value: true }

referenced_states:
  - project_grown
  - load_grows_with_project

injects:
  - name: startup_source_grows_with_project
    family: data
    applies_when: { op: eq, path: sensor_run, value: false }
    effect: { load_grows_with_project: true }
---

## Main flow

1. [grow_project] Developer: the project reaches 500 tickets and thousands of decisions.
   - effect: { project_grown: true }
   - goto: 2
2. [run_sensor_load_bounded] Developer: runs npm run check:context-budget → the startup load stays under its cap and does not grow with the project, PASS.
   - requires: { all: [ { op: eq, path: project_grown, value: true }, { op: eq, path: load_grows_with_project, value: false } ] }
   - effect: { sensor_run: true, load_within_cap: true, sensor_failed: false }
   - goto: end_success

## Alternate flows

## Exception flows

- 2a. condition: the startup load grows with the project
  - anchor: 2
  - applies_when: { all: [ { op: eq, path: project_grown, value: true }, { op: eq, path: load_grows_with_project, value: true } ] }
  - recovery: the human bounds or moves out of startup the source the sensor named, then runs it again
  - 2a1. [run_sensor_load_grows] Developer: runs npm run check:context-budget → the sensor fails, naming which source grew and by how much.
    - effect: { sensor_run: true, load_within_cap: false, sensor_failed: true, growing_source_named: true, growth_amount_named: true }
    - goto: end_failure
