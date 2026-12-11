---
# approved: CU7: En un teléfono de 390 px todo se lee y se apila sin scroll horizontal (salvo bloques de código); Donar abre el diálogo de PayPal y el aviso de novedades de la versión aparece como antes.
# TASK-266 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU7
name: Phone layout stacks without horizontal scroll; Donate and release pop-up work
actor: Visitor
level: user_goal
scope: docs/index.html at 390px, donate dialog, release pop-up
spec_version: CU7-v1
trigger: "A visitor opens the site on a 390 px phone"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  stacked_readable: false
  horizontal_scroll_outside_code: false
  donate_opens_paypal_dialog: false
  release_popup_as_before: false

success_postcondition:
  all:
    - { op: eq, path: stacked_readable, value: true }
    - { op: eq, path: horizontal_scroll_outside_code, value: false }
    - { op: eq, path: donate_opens_paypal_dialog, value: true }
    - { op: eq, path: release_popup_as_before, value: true }
failure_postcondition:
  all:
    - { op: eq, path: horizontal_scroll_outside_code, value: false }

referenced_states:
  - stacked_readable
  - donate_opens_paypal_dialog
  - release_popup_as_before
---

## Main flow

1. [open_phone] Visitor: opens the site at 390 px; the release pop-up appears as before for a new version.
   - effect: { release_popup_as_before: true }
   - goto: 2
2. [scroll_page] Visitor: scrolls the page; everything is readable and stacked with no horizontal scroll outside code blocks.
   - requires: { op: eq, path: release_popup_as_before, value: true }
   - effect: { stacked_readable: true, horizontal_scroll_outside_code: false }
   - goto: 3
3. [press_donate] Visitor: presses Donate and the PayPal dialog opens.
   - requires: { op: eq, path: stacked_readable, value: true }
   - effect: { donate_opens_paypal_dialog: true }
   - goto: end_success

## Alternate flows

## Exception flows
