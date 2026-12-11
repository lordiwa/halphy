---
# approved: CU6: Fallo — si el ticket activo falta o su archivo está roto, el brief dice que no encuentra el ticket y lo nombra; nunca inventa contenido.
# TASK-274 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU6
name: A missing or broken active ticket is named and no content is invented
actor: Orchestrator
level: user_goal
scope: node bin/init.js --task-brief
spec_version: CU6-v1
trigger: "The active ticket's file is missing or cannot be parsed"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  ticket_missing_or_broken: false
  brief_attempted: false
  ticket_named: false
  content_invented: false
  says_not_found: false

success_postcondition:
  all:
    - { op: eq, path: says_not_found, value: true }
    - { op: eq, path: ticket_named, value: true }
    - { op: eq, path: content_invented, value: false }
failure_postcondition:
  all:
    - { op: eq, path: content_invented, value: false }

referenced_states:
  - ticket_missing_or_broken
  - brief_attempted
---

## Main flow

1. [lose_ticket_file] Orchestrator: the active ticket's file is missing or broken.
   - effect: { ticket_missing_or_broken: true }
   - goto: 2
2. [run_task_brief_missing] Orchestrator: runs the brief command for the active ticket.
   - requires: { op: eq, path: ticket_missing_or_broken, value: true }
   - effect: { brief_attempted: true, says_not_found: true, ticket_named: true }
   - goto: 3
3. [stop_without_content] Orchestrator: reads that the ticket cannot be found, names it to the human and invents nothing.
   - requires: { op: eq, path: brief_attempted, value: true }
   - goto: end_success

## Alternate flows

## Exception flows
