---
# approved: CU1: Chat nuevo en este repo -> Claude Code carga un CLAUDE.md núcleo de <= 6k tokens reales (chars/2.75) que conserva textuales First-chat routing, RESUME FIRST, las tres obligaciones del flujo (pedido estructurado, casos aprobados antes del código, wargaming al final), human-in-the-loop, Repository Etiquette y una tabla de disparadores
# TASK-272 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU1
name: New chat loads a CLAUDE.md core of at most 6k tokens with the startup sections verbatim and a trigger table
actor: Orchestrator
level: user_goal
scope: CLAUDE.md core
spec_version: CU1-v1
trigger: "A new chat opens in the halphy repo"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  core_loaded: false
  core_within_6k: false
  startup_sections_verbatim: false
  trigger_table_present: false

success_postcondition:
  all:
    - { op: eq, path: core_loaded, value: true }
    - { op: eq, path: core_within_6k, value: true }
    - { op: eq, path: startup_sections_verbatim, value: true }
    - { op: eq, path: trigger_table_present, value: true }
failure_postcondition:
  all:
    - { op: eq, path: core_loaded, value: true }
    - { op: eq, path: core_within_6k, value: false }

referenced_states:
  - core_loaded
---

## Main flow

1. [open_chat] Orchestrator: a new chat opens and Claude Code auto-loads CLAUDE.md.
   - effect: { core_loaded: true }
   - goto: 2
2. [check_core] Orchestrator: the loaded core is <= 6k tokens (chars/2.75) and carries First-chat routing, RESUME FIRST, the three flow obligations, human-in-the-loop and Repository Etiquette verbatim, plus the trigger table.
   - requires: { op: eq, path: core_loaded, value: true }
   - effect: { core_within_6k: true, startup_sections_verbatim: true, trigger_table_present: true }
   - goto: end_success

## Alternate flows

## Exception flows
