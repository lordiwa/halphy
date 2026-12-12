---
# approved: CU8: Los únicos cambios de texto son las dos líneas de 'tests-first' (Cola de tickets real y Developer), en inglés y español, más el texto nuevo del flujo; nada más se reescribe.
# TASK-276 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU8
name: Only the two tests-first lines and the new flow text change
actor: Visitor
level: user_goal
scope: docs/index.html copy
spec_version: CU8-v1
trigger: "A visitor compares the page text with the previous version"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  two_lines_changed_en_es: false
  flow_text_new: false
  rest_unchanged: false

success_postcondition:
  all:
    - { op: eq, path: two_lines_changed_en_es, value: true }
    - { op: eq, path: flow_text_new, value: true }
    - { op: eq, path: rest_unchanged, value: true }
failure_postcondition:
  all:
    - { op: eq, path: two_lines_changed_en_es, value: true }

referenced_states:
  - two_lines_changed_en_es
  - flow_text_new
---

## Main flow

1. [read_changed_lines] Visitor: reads the ticket-queue and Developer lines, reworded in English and Spanish.
   - effect: { two_lines_changed_en_es: true }
   - goto: 2
2. [read_flow_text] Visitor: reads the new flow text.
   - requires: { op: eq, path: two_lines_changed_en_es, value: true }
   - effect: { flow_text_new: true }
   - goto: 3
3. [read_rest] Visitor: reads the rest of the page and finds the same words as before.
   - requires: { op: eq, path: flow_text_new, value: true }
   - effect: { rest_unchanged: true }
   - goto: end_success

## Alternate flows

## Exception flows
