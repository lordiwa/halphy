---
# approved: CU4: Fallo — pack_plan o pack_apply en una carpeta sin PROJECT.md: error que dice que primero hay que inicializar; nada escrito.
# TASK-264 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU4
name: pack tools without PROJECT.md error and write nothing
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tools pack_plan, pack_apply)
spec_version: CU4-v1
trigger: "pack_plan or pack_apply is called on a folder with no PROJECT.md"
preconditions:
  - the project folder has no PROJECT.md

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  called: false
  error_says_init_first: false
  wrote_something: false

success_postcondition:
  all:
    - { op: eq, path: error_says_init_first, value: true }
    - { op: eq, path: wrote_something, value: false }
failure_postcondition:
  any:
    - { op: eq, path: wrote_something, value: true }
    - { op: eq, path: error_says_init_first, value: false }

referenced_states:
  - called
---

## Main flow

1. [call_pack_plan_uninitialized] User: calls pack_plan on a folder without PROJECT.md.
   - effect: { called: true }
   - goto: 2
2. [error_init_first] User: gets an error saying to initialize first; nothing is written.
   - requires: { op: eq, path: called, value: true }
   - effect: { error_says_init_first: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the user calls pack_apply instead of pack_plan
  - anchor: 1
  - 1a1. [call_pack_apply_uninitialized] User: calls pack_apply on a folder without PROJECT.md.
    - effect: { called: true }
    - goto: 2
