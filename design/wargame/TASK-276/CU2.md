---
# approved: CU2: La sección del flujo del ticket se reproduce sola: el cuervo recorre las siete estaciones, el ticket de ejemplo se va llenando y recibe sus sellos, hacer clic en una estación salta a ese paso y Pausa/Play funciona; arranca en pausa para quien tiene movimiento reducido activado.
# TASK-276 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: The ticket flow plays on its own, jumps on click, pauses and respects reduced motion
actor: Visitor
level: user_goal
scope: docs/index.html flow section
spec_version: CU2-v1
trigger: "A visitor reaches the ticket flow section"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  playing: false
  advanced_on_its_own: false
  ticket_filled_and_stamped: false
  jumped_to_clicked_step: false
  pause_holds_step: false
  started_paused: false

success_postcondition:
  any:
    - all:
        - { op: eq, path: advanced_on_its_own, value: true }
        - { op: eq, path: ticket_filled_and_stamped, value: true }
        - { op: eq, path: jumped_to_clicked_step, value: true }
        - { op: eq, path: pause_holds_step, value: true }
    - { op: eq, path: started_paused, value: true }
failure_postcondition:
  all:
    - { op: eq, path: playing, value: false }

referenced_states:
  - playing
  - advanced_on_its_own
  - jumped_to_clicked_step
---

## Main flow

1. [flow_starts] Visitor: sees the flow start playing by itself.
   - effect: { playing: true }
   - goto: 2
2. [watch_advance] Visitor: watches the crow move through the seven stations while the example ticket fills in and gets its stamps.
   - requires: { op: eq, path: playing, value: true }
   - effect: { advanced_on_its_own: true, ticket_filled_and_stamped: true }
   - goto: 3
3. [click_station] Visitor: clicks a station and the flow jumps to that step.
   - requires: { op: eq, path: advanced_on_its_own, value: true }
   - effect: { jumped_to_clicked_step: true }
   - goto: 4
4. [press_pause] Visitor: presses Pause and the step stops changing; Play resumes it.
   - requires: { op: eq, path: jumped_to_clicked_step, value: true }
   - effect: { pause_holds_step: true, playing: false }
   - goto: end_success

## Alternate flows

- 1a. condition: the visitor has reduced motion turned on
  - anchor: 1
  - 1a1. [flow_starts_paused] Visitor: sees the flow start paused on the first step.
    - effect: { started_paused: true, playing: false }
    - goto: end_success

## Exception flows
