---
# approved: CU7: Negativo — el archivo del ticket, append_comment, close_task y los guards de cierre se comportan exactamente igual que antes; cerrar un ticket con muchos comentarios da el mismo resultado que hoy.
# TASK-274 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU7
name: Ticket file, append_comment, close_task and close guards behave exactly as before
actor: Orchestrator
level: user_goal
scope: tasks/*.json, append_comment, close_task, close guards
spec_version: CU7-v1
trigger: "A ticket with many comments is commented on and closed after the brief exists"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  many_comments: false
  comment_appended_same: false
  ticket_file_unchanged_format: false
  close_result_same: false
  guards_same: false

success_postcondition:
  all:
    - { op: eq, path: comment_appended_same, value: true }
    - { op: eq, path: ticket_file_unchanged_format, value: true }
    - { op: eq, path: close_result_same, value: true }
    - { op: eq, path: guards_same, value: true }
failure_postcondition:
  all:
    - { op: eq, path: guards_same, value: true }

referenced_states:
  - many_comments
  - comment_appended_same
  - guards_same
---

## Main flow

1. [ticket_with_many_comments] Orchestrator: works on a ticket that has many comments.
   - effect: { many_comments: true }
   - goto: 2
2. [append_comment_as_before] Orchestrator: appends a comment; the ticket file keeps the same format and the full comment.
   - requires: { op: eq, path: many_comments, value: true }
   - effect: { comment_appended_same: true, ticket_file_unchanged_format: true, guards_same: true }
   - goto: 3
3. [close_task_as_before] Orchestrator: closes the ticket; the guards run on the full ticket and the result is the same as before.
   - requires: { all: [ { op: eq, path: comment_appended_same, value: true }, { op: eq, path: guards_same, value: true } ] }
   - effect: { close_result_same: true }
   - goto: end_success

## Alternate flows

## Exception flows
