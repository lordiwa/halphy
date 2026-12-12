---
# approved: CU3: Al cambiar EN/ES todo el texto aparece en los dos idiomas, incluidas las siete descripciones nuevas de los pasos y el ticket de ejemplo.
# TASK-276 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: EN/ES shows all text in both languages including the flow and example ticket
actor: Visitor
level: user_goal
scope: docs/index.html i18n
spec_version: CU3-v1
trigger: "A visitor switches the language"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  en_complete: false
  es_page_complete: false
  es_flow_and_ticket_complete: false

success_postcondition:
  all:
    - { op: eq, path: en_complete, value: true }
    - { op: eq, path: es_page_complete, value: true }
    - { op: eq, path: es_flow_and_ticket_complete, value: true }
failure_postcondition:
  all:
    - { op: eq, path: en_complete, value: true }

referenced_states:
  - en_complete
  - es_page_complete
---

## Main flow

1. [read_en] Visitor: reads the page in English with all text present.
   - effect: { en_complete: true }
   - goto: 2
2. [switch_es] Visitor: presses ES and the whole page shows in Spanish.
   - requires: { op: eq, path: en_complete, value: true }
   - effect: { es_page_complete: true }
   - goto: 3
3. [read_flow_es] Visitor: reads the seven step descriptions and the example ticket in Spanish.
   - requires: { op: eq, path: es_page_complete, value: true }
   - effect: { es_flow_and_ticket_complete: true }
   - goto: end_success

## Alternate flows

## Exception flows
