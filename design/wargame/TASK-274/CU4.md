---
# approved: CU4: Fallo — un campo o comentario solo más grande que el tope se acorta con una marca visible que dice dónde abrirlo completo; nunca se corta en silencio.
# TASK-274 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU4
name: A single field or comment larger than the cap is shortened with a visible marker naming where to open it
actor: Orchestrator
level: user_goal
scope: node bin/init.js --task-brief
spec_version: CU4-v1
trigger: "The active ticket has one field or comment that alone exceeds the cap"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  oversize_field: false
  brief_loaded: false
  field_shortened: false
  marker_visible: false
  marker_names_where: false
  silent_cut: false

success_postcondition:
  all:
    - { op: eq, path: field_shortened, value: true }
    - { op: eq, path: marker_visible, value: true }
    - { op: eq, path: marker_names_where, value: true }
    - { op: eq, path: silent_cut, value: false }
failure_postcondition:
  all:
    - { op: eq, path: silent_cut, value: false }

referenced_states:
  - oversize_field
  - brief_loaded
  - marker_visible
---

## Main flow

1. [ticket_with_oversize_field] Orchestrator: the active ticket has a field or comment that alone is larger than the cap.
   - effect: { oversize_field: true }
   - goto: 2
2. [run_task_brief_oversize] Orchestrator: runs the brief command.
   - requires: { op: eq, path: oversize_field, value: true }
   - effect: { brief_loaded: true, field_shortened: true, marker_visible: true, marker_names_where: true }
   - goto: 3
3. [follow_marker] Orchestrator: reads the marker and knows the command that opens the whole field or comment.
   - requires: { all: [ { op: eq, path: brief_loaded, value: true }, { op: eq, path: marker_visible, value: true } ] }
   - goto: end_success

## Alternate flows

## Exception flows
