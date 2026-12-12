---
# approved: CU4: Donar abre el diálogo de PayPal y el aviso de novedades aparece como antes, ambos con el estilo nuevo.
# TASK-276 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU4
name: Donate dialog and release pop-up work as before in the new style
actor: Visitor
level: user_goal
scope: docs/index.html donate dialog and release pop-up
spec_version: CU4-v1
trigger: "A visitor opens the site for a new version and presses Donate"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  popup_shown_as_before: false
  popup_dismissed: false
  donate_dialog_open: false

success_postcondition:
  all:
    - { op: eq, path: popup_shown_as_before, value: true }
    - { op: eq, path: donate_dialog_open, value: true }
failure_postcondition:
  all:
    - { op: eq, path: popup_shown_as_before, value: true }

referenced_states:
  - popup_shown_as_before
  - popup_dismissed
---

## Main flow

1. [see_popup] Visitor: sees the release pop-up, restyled, as before.
   - effect: { popup_shown_as_before: true }
   - goto: 2
2. [dismiss_popup] Visitor: dismisses the pop-up.
   - requires: { op: eq, path: popup_shown_as_before, value: true }
   - effect: { popup_dismissed: true }
   - goto: 3
3. [press_donate] Visitor: presses Donate and the restyled PayPal dialog opens.
   - requires: { op: eq, path: popup_dismissed, value: true }
   - effect: { donate_dialog_open: true }
   - goto: end_success

## Alternate flows

## Exception flows
