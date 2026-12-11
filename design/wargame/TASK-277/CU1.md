---
# approved: CU1: La home muestra v0.25.0 y el aviso titulado "What's new in v0.25.0" lista lo que 0.25.0 realmente trajo, en inglés y español: Halphy funciona desde cualquier cliente MCP, los chats nuevos arrancan con mucho menos contexto, el design pack y el reporte de bugs están disponibles desde MCP, y el limpiador de secretos del reporte de bugs enmascara más secretos.
# TASK-277 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU1
name: Home shows v0.25.0 and the pop-up lists what 0.25.0 shipped in EN and ES
actor: Visitor
level: user_goal
scope: docs/
spec_version: CU1-v1
trigger: "A visitor opens the home page"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  version_shown: false
  popup_en_ok: false
  popup_es_ok: false

success_postcondition:
  all:
    - { op: eq, path: version_shown, value: true }
    - { op: eq, path: popup_en_ok, value: true }
    - { op: eq, path: popup_es_ok, value: true }
failure_postcondition:
  all:
    - { op: eq, path: version_shown, value: true }

referenced_states:
  - version_shown
  - popup_en_ok
---

## Main flow

1. [open_home] Visitor: opens the home and sees v0.25.0.
   - effect: { version_shown: true }
   - goto: 2
2. [read_popup_en] Visitor: reads the pop-up with the four 0.25.0 items in English.
   - requires: { op: eq, path: version_shown, value: true }
   - effect: { popup_en_ok: true }
   - goto: 3
3. [read_popup_es] Visitor: switches to Spanish and reads the same four items.
   - requires: { op: eq, path: popup_en_ok, value: true }
   - effect: { popup_es_ok: true }
   - goto: end_success

## Alternate flows

## Exception flows
