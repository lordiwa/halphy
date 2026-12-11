---
# approved: CU2: Al cambiar EN/ES, las dos versiones muestran todo el texto, dicen Halphy y funcionan igual.
# TASK-266 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: EN/ES toggle shows all text in both languages and behaves the same
actor: Visitor
level: user_goal
scope: docs/index.html i18n
spec_version: CU2-v1
trigger: "A visitor switches the language between EN and ES"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  lang: en
  en_complete: false
  es_complete: false
  says_halphy_both: false
  same_behaviour: false

success_postcondition:
  all:
    - { op: eq, path: en_complete, value: true }
    - { op: eq, path: es_complete, value: true }
    - { op: eq, path: says_halphy_both, value: true }
    - { op: eq, path: same_behaviour, value: true }
failure_postcondition:
  all:
    - { op: eq, path: says_halphy_both, value: true }

referenced_states:
  - lang
  - en_complete
  - es_complete
---

## Main flow

1. [view_en] Visitor: reads the page in English; all text is shown and it says Halphy.
   - requires: { op: eq, path: lang, value: en }
   - effect: { en_complete: true }
   - goto: 2
2. [switch_es] Visitor: presses ES; the page re-renders in Spanish with all text, saying Halphy.
   - requires: { op: eq, path: en_complete, value: true }
   - effect: { lang: es, es_complete: true, says_halphy_both: true }
   - goto: 3
3. [use_es] Visitor: uses links, Donate and the toggle in Spanish and they work as in English.
   - requires: { op: eq, path: es_complete, value: true }
   - effect: { same_behaviour: true }
   - goto: end_success

## Alternate flows

## Exception flows
