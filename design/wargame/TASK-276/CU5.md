---
# approved: CU5: Los comandos de instalación y el bloque MCP quedan iguales a hoy.
# TASK-276 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU5
name: Install commands and the MCP block are unchanged
actor: Visitor
level: user_goal
scope: docs/index.html install and MCP sections
spec_version: CU5-v1
trigger: "A visitor reads the install instructions"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  install_commands_same: false
  mcp_block_same: false

success_postcondition:
  all:
    - { op: eq, path: install_commands_same, value: true }
    - { op: eq, path: mcp_block_same, value: true }
failure_postcondition:
  all:
    - { op: eq, path: install_commands_same, value: true }

referenced_states:
  - install_commands_same
---

## Main flow

1. [read_install] Visitor: reads the install commands, the same as before.
   - effect: { install_commands_same: true }
   - goto: 2
2. [read_mcp] Visitor: reads the MCP block, the same as before.
   - requires: { op: eq, path: install_commands_same, value: true }
   - effect: { mcp_block_same: true }
   - goto: end_success

## Alternate flows

## Exception flows
