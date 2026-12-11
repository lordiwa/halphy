---
# approved: CU3: Preguntar algo del pasado ('¿por qué se decidió X?', '¿qué hizo la sesión del 2 de octubre?') -> el orquestador sigue la referencia del índice al detalle y abre solo ese archivo chico
# TASK-268 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: A question about the past is answered by following the index reference and opening only that one small detail file
actor: Human
level: user_goal
scope: references/history-store.md + state/history/
spec_version: CU3-v1
trigger: "The human asks why X was decided or what a past session did"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  question_asked: false
  index_line_found: false
  ref_followed: false
  details_opened: 0
  answered_from_detail: false
  bulk_loaded: false

success_postcondition:
  all:
    - { op: eq, path: question_asked, value: true }
    - { op: eq, path: index_line_found, value: true }
    - { op: eq, path: ref_followed, value: true }
    - { op: eq, path: details_opened, value: 1 }
    - { op: eq, path: answered_from_detail, value: true }
    - { op: eq, path: bulk_loaded, value: false }
failure_postcondition:
  all:
    - { op: eq, path: question_asked, value: true }
    - { op: eq, path: bulk_loaded, value: false }

referenced_states:
  - question_asked
  - index_line_found
  - ref_followed
---

## Main flow

1. [ask_about_past] Human: asks "why was X decided?" or "what did the session of October 2 do?".
   - effect: { question_asked: true }
   - goto: 2
2. [find_index_line] Orchestrator: finds the matching one-line entry in the history index (root recent/periods, or the month index for older spans) with its reference.
   - requires: { op: eq, path: question_asked, value: true }
   - effect: { index_line_found: true }
   - goto: 3
3. [follow_reference] Orchestrator: follows that entry's reference to its detail file and opens only that one small file.
   - requires: { op: eq, path: index_line_found, value: true }
   - effect: { ref_followed: true, details_opened: { inc: 1 } }
   - goto: 4
4. [answer_from_detail] Orchestrator: answers the human from that detail file.
   - requires: { op: eq, path: ref_followed, value: true }
   - effect: { answered_from_detail: true }
   - goto: end_success

## Alternate flows

## Exception flows
