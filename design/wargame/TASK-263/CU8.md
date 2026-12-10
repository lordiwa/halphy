---
# approved: CU8: Negativo — el plugin de Claude Code sigue funcionando igual (halphy-tasks sin cambios de comportamiento) y en Claude Code no aparecen prompts duplicados.
# TASK-263 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU8
name: The Claude Code plugin keeps working the same and shows no duplicated prompts
actor: User
level: user_goal
scope: halphy Claude Code plugin (halphy-tasks MCP server dist/mcp-server.cjs)
spec_version: CU8-v1
trigger: "The user runs Claude Code with the halphy plugin installed after the portable server shipped"
preconditions:
  - the halphy plugin is installed in Claude Code

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  plugin_loaded: false
  tools_same_as_before: false
  duplicated_prompts: false

success_postcondition:
  all:
    - { op: eq, path: tools_same_as_before, value: true }
    - { op: eq, path: duplicated_prompts, value: false }
failure_postcondition:
  any:
    - { op: eq, path: duplicated_prompts, value: true }
    - { op: eq, path: tools_same_as_before, value: false }

referenced_states:
  - plugin_loaded
---

## Main flow

1. [load_plugin_in_claude_code] User: starts Claude Code with the halphy plugin → halphy-tasks starts as before.
   - effect: { plugin_loaded: true }
   - goto: 2
2. [same_tools_no_prompts] User: sees the same halphy-tasks tools with the same behaviour and no MCP prompts duplicating the /halphy commands.
   - requires: { op: eq, path: plugin_loaded, value: true }
   - effect: { tools_same_as_before: true }
   - goto: end_success
