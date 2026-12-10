---
# approved: CU4: Alternativo — sin HALPHY_PROJECT_DIR pero con roots MCP informados por el cliente, se usa el primer root como carpeta del proyecto.
# TASK-263 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU4
name: Without HALPHY_PROJECT_DIR, the first MCP root is the project folder
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (project folder resolution)
spec_version: CU4-v1
trigger: "A client that reports MCP roots calls a project tool, with HALPHY_PROJECT_DIR unset"
preconditions:
  - HALPHY_PROJECT_DIR is not set
  - the client reports at least one MCP root

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  tool_called: false
  project_dir: none

success_postcondition:
  { op: eq, path: project_dir, value: first_root }
failure_postcondition:
  any:
    - { op: eq, path: project_dir, value: none }
    - { op: eq, path: project_dir, value: cwd }
    - { op: eq, path: project_dir, value: other_root }

referenced_states:
  - tool_called
---

## Main flow

1. [call_project_tool_with_roots] User: calls a tool that touches the project from a client that reports roots → the server asks the client for its roots.
   - effect: { tool_called: true }
   - goto: 2
2. [first_root_used] User: the tool works on the first root's folder.
   - requires: { op: eq, path: tool_called, value: true }
   - effect: { project_dir: first_root }
   - goto: end_success
