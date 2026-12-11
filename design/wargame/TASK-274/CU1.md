---
# approved: CU1: Principal — retomar con un ticket activo grande (p. ej. TASK-264) carga el brief: estado, resumen, descripción, criterios de aceptación completos, FINDING-HIGH abiertos y los últimos comentarios; el brief pesa como máximo 4,000 tokens, check:context-budget mide el brief y no el archivo, y el arranque queda bajo 20k.
# TASK-274 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU1
name: Resuming with a large active ticket loads a bounded brief and startup stays under 20k
actor: Orchestrator
level: user_goal
scope: RESUME FIRST step 3 (node bin/init.js --task-brief) and npm run check:context-budget
spec_version: CU1-v1
trigger: "A new chat resumes a session whose active_task is a large ticket"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  active_ticket_large: false
  brief_loaded: false
  brief_has_status: false
  brief_has_summary: false
  brief_has_description: false
  acs_complete: false
  open_highs_shown: false
  recent_comments_shown: false
  brief_within_cap: false
  sensor_measures_brief: false
  startup_under_cap: false

success_postcondition:
  all:
    - { op: eq, path: brief_loaded, value: true }
    - { op: eq, path: brief_has_status, value: true }
    - { op: eq, path: brief_has_summary, value: true }
    - { op: eq, path: brief_has_description, value: true }
    - { op: eq, path: acs_complete, value: true }
    - { op: eq, path: open_highs_shown, value: true }
    - { op: eq, path: recent_comments_shown, value: true }
    - { op: eq, path: brief_within_cap, value: true }
    - { op: eq, path: sensor_measures_brief, value: true }
    - { op: eq, path: startup_under_cap, value: true }
failure_postcondition:
  all:
    - { op: eq, path: brief_within_cap, value: true }

referenced_states:
  - active_ticket_large
  - brief_loaded
  - brief_within_cap
  - sensor_measures_brief
---

## Main flow

1. [open_session_with_large_ticket] Orchestrator: resumes a session whose active_task is a large ticket such as TASK-264.
   - effect: { active_ticket_large: true }
   - goto: 2
2. [run_task_brief] Orchestrator: at RESUME FIRST step 3 runs the brief command instead of reading the ticket file.
   - requires: { op: eq, path: active_ticket_large, value: true }
   - effect: { brief_loaded: true, brief_has_status: true, brief_has_summary: true, brief_has_description: true, acs_complete: true, open_highs_shown: true, recent_comments_shown: true, brief_within_cap: true }
   - goto: 3
3. [run_budget_sensor] Orchestrator: runs npm run check:context-budget, which measures the brief and not the raw file.
   - requires: { op: eq, path: brief_loaded, value: true }
   - effect: { sensor_measures_brief: true }
   - goto: 4
4. [confirm_startup_under_cap] System: reports a startup total under 20,000 tokens with the brief at most 4,000.
   - requires: { all: [ { op: eq, path: sensor_measures_brief, value: true }, { op: eq, path: brief_within_cap, value: true } ] }
   - effect: { startup_under_cap: true }
   - goto: end_success

## Alternate flows

## Exception flows
