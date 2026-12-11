---
# approved: CU3: Alternativo — pack_apply dos veces: la segunda no cambia nada.
# TASK-264 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: A second pack_apply changes nothing
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tool pack_apply)
spec_version: CU3-v1
trigger: "The user runs pack_apply again on a project where it already ran"
preconditions:
  - pack_apply already ran once on this project

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  second_apply: false
  nothing_changed: false

success_postcondition:
  { op: eq, path: nothing_changed, value: true }
failure_postcondition:
  { op: eq, path: nothing_changed, value: false }

referenced_states:
  - second_apply
---

## Main flow

1. [run_pack_apply_again] User: runs pack_apply a second time.
   - effect: { second_apply: true }
   - goto: 2
2. [no_changes] User: the second run changes nothing in the project.
   - requires: { op: eq, path: second_apply, value: true }
   - effect: { nothing_changed: true }
   - goto: end_success
