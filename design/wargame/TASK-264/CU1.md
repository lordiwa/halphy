---
# approved: CU1: Principal — en un proyecto inicializado, pack_plan muestra qué skills se instalarían, quitarían o reemplazarían; no se escribe nada.
# TASK-264 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU1
name: pack_plan shows the plan and writes nothing
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tool pack_plan)
spec_version: CU1-v1
trigger: "The user asks for pack_plan in an initialized project"
preconditions:
  - the project is initialized

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  plan_requested: false
  plan_shown: false
  wrote_something: false

success_postcondition:
  all:
    - { op: eq, path: plan_shown, value: true }
    - { op: eq, path: wrote_something, value: false }
failure_postcondition:
  any:
    - { op: eq, path: wrote_something, value: true }
    - { op: eq, path: plan_shown, value: false }

referenced_states:
  - plan_requested
---

## Main flow

1. [request_pack_plan] User: asks for pack_plan → the server computes install/remove/replace for the project.
   - effect: { plan_requested: true }
   - goto: 2
2. [see_plan_nothing_written] User: sees what would be installed, removed or replaced; nothing is written.
   - requires: { op: eq, path: plan_requested, value: true }
   - effect: { plan_shown: true }
   - goto: end_success
