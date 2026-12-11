---
# approved: CU5: Fallo — un [FINDING-HIGH] sin resolver en un comentario viejo aparece siempre en el brief, sin importar su antigüedad.
# TASK-274 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU5
name: An unresolved FINDING-HIGH in an old comment always appears in the brief
actor: Orchestrator
level: user_goal
scope: node bin/init.js --task-brief
spec_version: CU5-v1
trigger: "The active ticket has an unresolved FINDING-HIGH in an old comment, followed by many newer comments"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  old_open_high: false
  many_newer_comments: false
  brief_loaded: false
  open_high_shown: false

success_postcondition:
  all:
    - { op: eq, path: brief_loaded, value: true }
    - { op: eq, path: open_high_shown, value: true }
failure_postcondition:
  all:
    - { op: eq, path: open_high_shown, value: true }

referenced_states:
  - old_open_high
  - many_newer_comments
  - brief_loaded
---

## Main flow

1. [record_old_open_high] Orchestrator: an old comment carries a FINDING-HIGH with no RESOLVED or DEGRADED marker.
   - effect: { old_open_high: true }
   - goto: 2
2. [add_many_newer_comments] Orchestrator: many newer comments follow it on the ticket.
   - requires: { op: eq, path: old_open_high, value: true }
   - effect: { many_newer_comments: true }
   - goto: 3
3. [run_task_brief_findings] Orchestrator: runs the brief command.
   - requires: { op: eq, path: many_newer_comments, value: true }
   - effect: { brief_loaded: true, open_high_shown: true }
   - goto: 4
4. [see_open_high] Orchestrator: sees the open finding with its id and comment number in the brief.
   - requires: { op: eq, path: brief_loaded, value: true }
   - goto: end_success

## Alternate flows

## Exception flows
