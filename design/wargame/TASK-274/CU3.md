---
# approved: CU3: Alternativo — un ticket chico que entra bajo el tope da un brief con todos los comentarios completos; no se corta nada.
# TASK-274 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: A small ticket that fits under the cap gets a brief with every comment complete and nothing cut
actor: Orchestrator
level: user_goal
scope: node bin/init.js --task-brief
spec_version: CU3-v1
trigger: "The active ticket is small enough to fit under the 4,000-token cap"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  ticket_fits_cap: false
  brief_loaded: false
  all_comments_complete: false
  anything_cut: false

success_postcondition:
  all:
    - { op: eq, path: brief_loaded, value: true }
    - { op: eq, path: all_comments_complete, value: true }
    - { op: eq, path: anything_cut, value: false }
failure_postcondition:
  all:
    - { op: eq, path: anything_cut, value: false }

referenced_states:
  - ticket_fits_cap
  - brief_loaded
---

## Main flow

1. [select_small_ticket] Orchestrator: the active ticket fits under the cap.
   - effect: { ticket_fits_cap: true }
   - goto: 2
2. [run_task_brief_small] Orchestrator: runs the brief command for that ticket.
   - requires: { op: eq, path: ticket_fits_cap, value: true }
   - effect: { brief_loaded: true, all_comments_complete: true }
   - goto: 3
3. [check_nothing_cut] Orchestrator: sees every comment whole and no shortened or omitted marker.
   - requires: { op: eq, path: brief_loaded, value: true }
   - goto: end_success

## Alternate flows

## Exception flows
