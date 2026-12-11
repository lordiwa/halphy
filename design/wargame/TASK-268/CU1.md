---
# approved: CU1: Abrir una sesión nueva con sesión activa en un proyecto largo -> RESUME FIRST da el mismo resultado que hoy; solo se carga el índice raíz + el handoff; total <= 20k tokens
# TASK-268 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU1
name: New session with an active session resumes as today, loading only the root history index plus the handoff, within 20k tokens
actor: Orchestrator
level: user_goal
scope: RESUME FIRST (step 2b history index) + npm run check:context-budget
spec_version: CU1-v1
trigger: "A new orchestrator chat opens in a long project whose pointer names an active session"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4
  injects: 4

initial_world:
  pointer_read: false
  bundle_read: false
  root_index_read: false
  detail_opened: false
  restated: false
  load_measured: false
  load_within_cap: false
  over_cap: false
  sensor_failed: false

success_postcondition:
  all:
    - { op: eq, path: pointer_read, value: true }
    - { op: eq, path: bundle_read, value: true }
    - { op: eq, path: root_index_read, value: true }
    - { op: eq, path: detail_opened, value: false }
    - { op: eq, path: restated, value: true }
    - { op: eq, path: load_measured, value: true }
    - { op: eq, path: load_within_cap, value: true }
    - { op: eq, path: sensor_failed, value: false }
failure_postcondition:
  all:
    - { op: eq, path: load_measured, value: true }
    - { op: eq, path: load_within_cap, value: false }
    - { op: eq, path: sensor_failed, value: true }

referenced_states:
  - pointer_read
  - bundle_read
  - root_index_read
  - restated
  - over_cap

injects:
  - name: startup_load_over_cap
    family: data
    applies_when: { op: eq, path: load_measured, value: false }
    effect: { over_cap: true }
---

## Main flow

1. [read_pointer] Orchestrator: reads state/session.json → active_session_id is non-null.
   - effect: { pointer_read: true }
   - goto: 2
2. [read_bundle] Orchestrator: reads the active bundle state/sessions/<id>/session.json (handoff_summary, next_action).
   - requires: { op: eq, path: pointer_read, value: true }
   - effect: { bundle_read: true }
   - goto: 3
3. [read_root_index] Orchestrator: reads state/history/index.json (the bounded root index) and opens no detail file.
   - requires: { op: eq, path: bundle_read, value: true }
   - effect: { root_index_read: true }
   - goto: 4
4. [restate_handoff] Orchestrator: restates handoff_summary and next_action to the human and asks for confirmation, the same as today.
   - requires: { op: eq, path: root_index_read, value: true }
   - effect: { restated: true }
   - goto: 5
5. [measure_load_within_cap] Developer: runs npm run check:context-budget → the startup load is measured and total <= 20k tokens, PASS.
   - requires: { all: [ { op: eq, path: restated, value: true }, { op: eq, path: over_cap, value: false } ] }
   - effect: { load_measured: true, load_within_cap: true, sensor_failed: false }
   - goto: end_success

## Alternate flows

## Exception flows

- 5a. condition: the measured startup load is over 20k tokens
  - anchor: 5
  - applies_when: { all: [ { op: eq, path: restated, value: true }, { op: eq, path: over_cap, value: true } ] }
  - recovery: the human reduces the oversized source the sensor named and runs it again
  - 5a1. [measure_load_over_cap] Developer: runs npm run check:context-budget → total > 20k tokens, the sensor fails naming the source.
    - effect: { load_measured: true, load_within_cap: false, sensor_failed: true }
    - goto: end_failure
