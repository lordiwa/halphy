---
# approved: CU2: Alternativo — en un cliente que solo soporta tools (Cursor), el usuario pide las tareas listas y cargar el rol orchestrator; obtiene list_ready y el texto del skill vía load_skill/load_role.
# TASK-263 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: Tools-only client lists ready tasks and loads the orchestrator role
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tools list_ready, load_skill, load_role)
spec_version: CU2-v1
trigger: "The user works in a tools-only MCP client (Cursor) with halphy-mcp configured on an initialized project"
preconditions:
  - the client supports MCP tools only (no prompts, no resources)
  - the project is initialized

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  ready_list_shown: false
  role_text_shown: false

success_postcondition:
  all:
    - { op: eq, path: ready_list_shown, value: true }
    - { op: eq, path: role_text_shown, value: true }
failure_postcondition:
  any:
    - { op: eq, path: ready_list_shown, value: false }
    - { op: eq, path: role_text_shown, value: false }

referenced_states:
  - ready_list_shown
---

## Main flow

1. [ask_ready_tasks] User: asks for the ready tasks → the model calls list_ready and shows the list.
   - effect: { ready_list_shown: true }
   - goto: 2
2. [ask_load_orchestrator_role] User: asks to load the orchestrator role → the model calls load_skill/load_role and gets the skill text.
   - requires: { op: eq, path: ready_list_shown, value: true }
   - effect: { role_text_shown: true }
   - goto: end_success
