---
# approved: CU1: Al abrir https://halphy.web.app carga la home rediseñada en la Dirección C (crema, índigo, amarillo, Nunito/DM Mono), con el cuervo robot vectorial nuevo en navegación, inicio, flujo y pie; no queda arte pixel ni rastro del monitor de hivemind.
# TASK-266 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU1
name: Home loads in Direction C with the vector crow and no pixel art
actor: Visitor
level: user_goal
scope: docs/index.html
spec_version: CU1-v1
trigger: "A visitor opens https://halphy.web.app"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  page_loaded: false
  direction_c_style: false
  crow_in_nav_hero_flow_footer: false
  pixel_art_or_hivemind_present: true

success_postcondition:
  all:
    - { op: eq, path: page_loaded, value: true }
    - { op: eq, path: direction_c_style, value: true }
    - { op: eq, path: crow_in_nav_hero_flow_footer, value: true }
    - { op: eq, path: pixel_art_or_hivemind_present, value: false }
failure_postcondition:
  all:
    - { op: eq, path: pixel_art_or_hivemind_present, value: false }

referenced_states:
  - page_loaded
  - direction_c_style
---

## Main flow

1. [open_home] Visitor: opens https://halphy.web.app and the home page loads.
   - effect: { page_loaded: true, pixel_art_or_hivemind_present: false }
   - goto: 2
2. [see_direction_c] Visitor: sees the cream, indigo and yellow palette with Nunito and DM Mono type.
   - requires: { op: eq, path: page_loaded, value: true }
   - effect: { direction_c_style: true }
   - goto: 3
3. [see_crow] Visitor: sees the new vector robot crow in the navigation, hero, flow section and footer.
   - requires: { op: eq, path: direction_c_style, value: true }
   - effect: { crow_in_nav_hero_flow_footer: true }
   - goto: end_success

## Alternate flows

## Exception flows
