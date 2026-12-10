---
# approved: CU6: Fallo — HALPHY_PROJECT_DIR apunta a una carpeta inexistente: error, no se crea nada.
# TASK-263 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU6
name: HALPHY_PROJECT_DIR pointing at a missing folder is an error and creates nothing
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (project folder resolution)
spec_version: CU6-v1
trigger: "A project tool is called with HALPHY_PROJECT_DIR set to a folder that does not exist"
preconditions:
  - HALPHY_PROJECT_DIR is set to a path that does not exist

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  tool_called: false
  error_returned: false
  folder_created: false

success_postcondition:
  all:
    - { op: eq, path: error_returned, value: true }
    - { op: eq, path: folder_created, value: false }
failure_postcondition:
  any:
    - { op: eq, path: folder_created, value: true }
    - { op: eq, path: error_returned, value: false }

referenced_states:
  - tool_called
---

## Main flow

1. [call_tool_with_missing_dir] User: calls a project tool with HALPHY_PROJECT_DIR pointing at a missing folder → the server checks the folder.
   - effect: { tool_called: true }
   - goto: 2
2. [error_nothing_created] User: gets an error; the folder is not created and nothing is written.
   - requires: { op: eq, path: tool_called, value: true }
   - effect: { error_returned: true }
   - goto: end_success
