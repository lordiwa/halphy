---
# approved: CU4: La pestaña muestra el título de Halphy y un favicon con la cabeza del cuervo simplificada, legible a 32 px; la imagen al compartir (og) usa el cuervo nuevo.
# TASK-266 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU4
name: Tab title, readable crow-head favicon and og share image
actor: Visitor
level: user_goal
scope: docs/favicon.svg, docs/favicon.png, docs/assets/halphy/og.png, meta tags
spec_version: CU4-v1
trigger: "A visitor opens the site in a tab or shares its link"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  tab_title_halphy: false
  favicon_crow_readable_32: false
  og_uses_new_crow: false

success_postcondition:
  all:
    - { op: eq, path: tab_title_halphy, value: true }
    - { op: eq, path: favicon_crow_readable_32, value: true }
    - { op: eq, path: og_uses_new_crow, value: true }
failure_postcondition:
  all:
    - { op: eq, path: tab_title_halphy, value: true }

referenced_states:
  - tab_title_halphy
  - favicon_crow_readable_32
---

## Main flow

1. [see_tab] Visitor: sees the tab titled Halphy.
   - effect: { tab_title_halphy: true }
   - goto: 2
2. [see_favicon] Visitor: sees the simplified crow-head favicon, readable at 32 px.
   - requires: { op: eq, path: tab_title_halphy, value: true }
   - effect: { favicon_crow_readable_32: true }
   - goto: 3
3. [share_link] Visitor: shares the link and the preview image shows the new crow.
   - requires: { op: eq, path: favicon_crow_readable_32, value: true }
   - effect: { og_uses_new_crow: true }
   - goto: end_success

## Alternate flows

## Exception flows
