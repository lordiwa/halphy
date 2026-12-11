---
# approved: CU5: Las instrucciones de instalación apuntan a lordiwa/halphy y funcionan tal como están escritas, e incluyen la sección corta de MCP para Claude Desktop / Cursor con el snippet npx.
# TASK-266 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU5
name: Install instructions point to lordiwa/halphy and include the MCP npx section
actor: Visitor
level: user_goal
scope: docs/index.html install and MCP sections
spec_version: CU5-v1
trigger: "A visitor follows the install instructions on the home page"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  points_to_lordiwa: false
  commands_work_as_written: false
  mcp_section_present: false

success_postcondition:
  all:
    - { op: eq, path: points_to_lordiwa, value: true }
    - { op: eq, path: commands_work_as_written, value: true }
    - { op: eq, path: mcp_section_present, value: true }
failure_postcondition:
  all:
    - { op: eq, path: points_to_lordiwa, value: true }

referenced_states:
  - points_to_lordiwa
  - commands_work_as_written
---

## Main flow

1. [read_install] Visitor: reads the install steps, which point to lordiwa/halphy.
   - effect: { points_to_lordiwa: true }
   - goto: 2
2. [run_install] Visitor: runs the commands exactly as written and they work.
   - requires: { op: eq, path: points_to_lordiwa, value: true }
   - effect: { commands_work_as_written: true }
   - goto: 3
3. [read_mcp] Visitor: finds the short Claude Desktop / Cursor section with the npx MCP snippet.
   - requires: { op: eq, path: commands_work_as_written, value: true }
   - effect: { mcp_section_present: true }
   - goto: end_success

## Alternate flows

## Exception flows
