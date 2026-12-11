---
# approved: CU2: Quien ya visitó el sitio ve el aviso una vez para v0.25.0, como en cada cambio de versión.
# TASK-277 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: Returning visitors see the pop-up once for v0.25.0
actor: Visitor
level: user_goal
scope: docs/
spec_version: CU2-v1
trigger: "A returning visitor opens the home page"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  popup_shown: false
  popup_dismissed: false
  popup_stays_hidden: false

success_postcondition:
  all:
    - { op: eq, path: popup_shown, value: true }
    - { op: eq, path: popup_dismissed, value: true }
    - { op: eq, path: popup_stays_hidden, value: true }
failure_postcondition:
  all:
    - { op: eq, path: popup_shown, value: true }

referenced_states:
  - popup_shown
  - popup_dismissed
---

## Main flow

1. [return_visit] Visitor: returns after dismissing an older version and sees the v0.25.0 pop-up.
   - effect: { popup_shown: true }
   - goto: 2
2. [dismiss_popup] Visitor: dismisses it.
   - requires: { op: eq, path: popup_shown, value: true }
   - effect: { popup_dismissed: true }
   - goto: 3
3. [reload_page] Visitor: reloads and the pop-up does not come back.
   - requires: { op: eq, path: popup_dismissed, value: true }
   - effect: { popup_stays_hidden: true }
   - goto: end_success

## Alternate flows

## Exception flows
