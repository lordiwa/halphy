---
# approved: CU1: https://halphy.web.app muestra el estilo más marcado en todas las secciones de la home (inicio, qué hace, tripulación, cómo se usa, comandos, pie), igual al diseño del canvas.
# TASK-276 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU1
name: Home shows the sharper style in every section
actor: Visitor
level: user_goal
scope: docs/index.html
spec_version: CU1-v1
trigger: "A visitor opens the home page"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  page_loaded: false
  top_sections_sharp: false
  bottom_sections_sharp: false

success_postcondition:
  all:
    - { op: eq, path: page_loaded, value: true }
    - { op: eq, path: top_sections_sharp, value: true }
    - { op: eq, path: bottom_sections_sharp, value: true }
failure_postcondition:
  all:
    - { op: eq, path: page_loaded, value: true }

referenced_states:
  - page_loaded
  - top_sections_sharp
---

## Main flow

1. [open_home] Visitor: opens the home page and it loads.
   - effect: { page_loaded: true }
   - goto: 2
2. [see_top] Visitor: sees the hero, what-it-does and crew sections in the sharper style of the canvas design.
   - requires: { op: eq, path: page_loaded, value: true }
   - effect: { top_sections_sharp: true }
   - goto: 3
3. [see_bottom] Visitor: sees how-to-use, commands and footer in the same style.
   - requires: { op: eq, path: top_sections_sharp, value: true }
   - effect: { bottom_sections_sharp: true }
   - goto: end_success

## Alternate flows

## Exception flows
