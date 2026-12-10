---
# approved: CU5: Fallo — sin HALPHY_PROJECT_DIR ni roots, cualquier tool que toque el proyecto devuelve un error claro con instrucciones de configuración y no escribe nada.
# TASK-263 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU5
name: No HALPHY_PROJECT_DIR and no roots gives a clear error and writes nothing
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (project folder resolution)
spec_version: CU5-v1
trigger: "A client with no MCP roots calls any project tool, with HALPHY_PROJECT_DIR unset"
preconditions:
  - HALPHY_PROJECT_DIR is not set
  - the client reports no MCP roots

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  tool_called: false
  error_with_instructions: false
  wrote_something: false

success_postcondition:
  all:
    - { op: eq, path: error_with_instructions, value: true }
    - { op: eq, path: wrote_something, value: false }
failure_postcondition:
  any:
    - { op: eq, path: wrote_something, value: true }
    - { op: eq, path: error_with_instructions, value: false }

referenced_states:
  - tool_called
---

## Main flow

1. [call_any_project_tool_unconfigured] User: calls any tool that touches the project (init_project, list_ready, create_task...) → the server finds no project folder.
   - effect: { tool_called: true }
   - goto: 2
2. [clear_error_nothing_written] User: gets a clear error explaining how to set HALPHY_PROJECT_DIR or roots; nothing is written anywhere.
   - requires: { op: eq, path: tool_called, value: true }
   - effect: { error_with_instructions: true }
   - goto: end_success
