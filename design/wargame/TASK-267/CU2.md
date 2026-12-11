---
# approved: CU2: Abrir una sesión sin sesión activa (puntero ausente o active_session_id null) -> igual que hoy: avisa idle y pide confirmación; lo cargado se mide y debe ser <= 20k tokens
# TASK-267 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: New session with no active session warns idle, asks for confirmation, and its startup load is measured within 20k tokens
actor: Orchestrator
level: user_goal
scope: RESUME FIRST + npm run check:context-budget
spec_version: CU2-v1
trigger: "A new orchestrator chat opens and there is no active session"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  no_active_session: false
  bundle_read: false
  idle_warned: false
  confirmation_asked: false
  load_measured: false
  load_within_cap: false
  over_cap: false
  sensor_failed: false

success_postcondition:
  all:
    - { op: eq, path: no_active_session, value: true }
    - { op: eq, path: bundle_read, value: false }
    - { op: eq, path: idle_warned, value: true }
    - { op: eq, path: confirmation_asked, value: true }
    - { op: eq, path: load_measured, value: true }
    - { op: eq, path: load_within_cap, value: true }
    - { op: eq, path: sensor_failed, value: false }
failure_postcondition:
  all:
    - { op: eq, path: load_measured, value: true }
    - { op: eq, path: load_within_cap, value: false }
    - { op: eq, path: sensor_failed, value: true }

referenced_states:
  - no_active_session
  - idle_warned
  - confirmation_asked
  - over_cap

injects:
  - name: startup_load_over_cap
    family: data
    applies_when: { op: eq, path: load_measured, value: false }
    effect: { over_cap: true }
---

## Main flow

1. [find_pointer_absent] Orchestrator: looks for state/session.json → the pointer file does not exist.
   - effect: { no_active_session: true }
   - goto: 2
2. [warn_idle] Orchestrator: tells the human the orchestrator is idle, the same as today, without reading any bundle.
   - requires: { op: eq, path: no_active_session, value: true }
   - effect: { idle_warned: true }
   - goto: 3
3. [ask_confirmation] Orchestrator: asks the human to confirm before starting a new session.
   - requires: { op: eq, path: idle_warned, value: true }
   - effect: { confirmation_asked: true }
   - goto: 4
4. [measure_load_within_cap] Developer: runs npm run check:context-budget → the loaded sources are measured and total <= 20k tokens, PASS.
   - requires: { all: [ { op: eq, path: confirmation_asked, value: true }, { op: eq, path: over_cap, value: false } ] }
   - effect: { load_measured: true, load_within_cap: true, sensor_failed: false }
   - goto: end_success

## Alternate flows

- 1a. condition: the pointer exists but active_session_id is null
  - anchor: 1
  - 1a1. [find_session_id_null] Orchestrator: reads state/session.json → active_session_id is null.
    - effect: { no_active_session: true }
    - goto: 2

## Exception flows

- 4a. condition: the measured startup load is over 20k tokens
  - anchor: 4
  - applies_when: { all: [ { op: eq, path: confirmation_asked, value: true }, { op: eq, path: over_cap, value: true } ] }
  - recovery: the human reduces the oversized source the sensor named and runs it again
  - 4a1. [measure_load_over_cap] Developer: runs npm run check:context-budget → total > 20k tokens, the sensor fails naming OVER CAP.
    - effect: { load_measured: true, load_within_cap: false, sensor_failed: true }
    - goto: end_failure
