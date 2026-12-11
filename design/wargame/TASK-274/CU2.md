---
# approved: CU2: Alternativo — el orquestador necesita un comentario viejo: el brief lista cada comentario por número, autor y primera línea, y abrir el comentario N por su número devuelve su texto completo.
# TASK-274 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: An old comment is found in the brief's numbered list and opened whole by its number
actor: Orchestrator
level: user_goal
scope: node bin/init.js --task-brief and --task-comment <KEY> <N>
spec_version: CU2-v1
trigger: "The orchestrator needs the full text of an old comment of the active ticket"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  brief_loaded: false
  list_has_every_comment: false
  comment_number_known: false
  full_comment_returned: false

success_postcondition:
  all:
    - { op: eq, path: list_has_every_comment, value: true }
    - { op: eq, path: full_comment_returned, value: true }
failure_postcondition:
  all:
    - { op: eq, path: full_comment_returned, value: false }

referenced_states:
  - brief_loaded
  - list_has_every_comment
  - comment_number_known
---

## Main flow

1. [load_brief] Orchestrator: loads the brief of the active ticket.
   - effect: { brief_loaded: true, list_has_every_comment: true }
   - goto: 2
2. [find_comment_in_list] Orchestrator: finds the old comment in the list by number, author and first line.
   - requires: { all: [ { op: eq, path: brief_loaded, value: true }, { op: eq, path: list_has_every_comment, value: true } ] }
   - effect: { comment_number_known: true }
   - goto: 3
3. [open_comment_by_number] Orchestrator: runs --task-comment with that number and gets the comment's full text.
   - requires: { op: eq, path: comment_number_known, value: true }
   - effect: { full_comment_returned: true }
   - goto: end_success

## Alternate flows

## Exception flows
