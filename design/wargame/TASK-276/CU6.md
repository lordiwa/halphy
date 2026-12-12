---
# approved: CU6: En un teléfono de 390 px todo se apila sin scroll horizontal fuera de los bloques de código, y la sección del flujo sigue siendo legible y usable.
# TASK-276 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU6
name: Phone layout stacks with no horizontal scroll and the flow stays usable
actor: Visitor
level: user_goal
scope: docs/index.html at 390px
spec_version: CU6-v1
trigger: "A visitor opens the site on a 390 px phone"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  opened_on_phone: false
  stacked_no_horizontal_scroll: false
  flow_readable_usable: false

success_postcondition:
  all:
    - { op: eq, path: stacked_no_horizontal_scroll, value: true }
    - { op: eq, path: flow_readable_usable, value: true }
failure_postcondition:
  all:
    - { op: eq, path: opened_on_phone, value: true }

referenced_states:
  - opened_on_phone
  - stacked_no_horizontal_scroll
---

## Main flow

1. [open_phone] Visitor: opens the site at 390 px.
   - effect: { opened_on_phone: true }
   - goto: 2
2. [scroll_page] Visitor: scrolls the page; everything stacks with no horizontal scroll outside code blocks.
   - requires: { op: eq, path: opened_on_phone, value: true }
   - effect: { stacked_no_horizontal_scroll: true }
   - goto: 3
3. [use_flow] Visitor: reads the flow section and taps a station; it is readable and responds.
   - requires: { op: eq, path: stacked_no_horizontal_scroll, value: true }
   - effect: { flow_readable_usable: true }
   - goto: end_success

## Alternate flows

## Exception flows
