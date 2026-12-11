---
# approved: CU2: Abrir una sesión sin sesión activa -> igual que hoy: avisa idle y pide confirmación; total <= 20k tokens
# TASK-268 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: New session with no active session reports idle and asks for confirmation, as today, within 20k tokens
actor: Orchestrator
level: user_goal
scope: RESUME FIRST (idle branch) + npm run check:context-budget
spec_version: CU2-v1
trigger: "A new orchestrator chat opens and the pointer has no active session"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4
  injects: 4

initial_world:
  pointer_read: false
  idle_reported: false
  confirmation_asked: false
  history_read: false
  load_measured: false
  load_within_cap: false
  over_cap: false
  sensor_failed: false

success_postcondition:
  all:
    - { op: eq, path: pointer_read, value: true }
    - { op: eq, path: idle_reported, value: true }
    - { op: eq, path: confirmation_asked, value: true }
    - { op: eq, path: history_read, value: false }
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
  - idle_reported
  - confirmation_asked
  - over_cap

injects:
  - name: startup_load_over_cap
    family: data
    applies_when: { op: eq, path: load_measured, value: false }
    effect: { over_cap: true }
---

## Main flow

1. [read_pointer_idle] Orchestrator: reads state/session.json → missing or active_session_id is null.
   - effect: { pointer_read: true }
   - goto: 2
2. [report_idle] Orchestrator: tells the human the orchestrator is idle, the same wording as today, without reading any bundle or history index.
   - requires: { op: eq, path: pointer_read, value: true }
   - effect: { idle_reported: true }
   - goto: 3
3. [ask_confirmation] Orchestrator: asks the human to confirm before starting a new session.
   - requires: { op: eq, path: idle_reported, value: true }
   - effect: { confirmation_asked: true }
   - goto: 4
4. [measure_load_within_cap] Developer: runs npm run check:context-budget → the idle startup load is measured and total <= 20k tokens, PASS.
   - requires: { all: [ { op: eq, path: confirmation_asked, value: true }, { op: eq, path: over_cap, value: false } ] }
   - effect: { load_measured: true, load_within_cap: true, sensor_failed: false }
   - goto: end_success

## Alternate flows

## Exception flows

- 4a. condition: the measured idle startup load is over 20k tokens
  - anchor: 4
  - applies_when: { all: [ { op: eq, path: confirmation_asked, value: true }, { op: eq, path: over_cap, value: true } ] }
  - recovery: the human reduces the oversized source the sensor named and runs it again
  - 4a1. [measure_load_over_cap] Developer: runs npm run check:context-budget → total > 20k tokens, the sensor fails naming the source.
    - effect: { load_measured: true, load_within_cap: false, sensor_failed: true }
    - goto: end_failure
