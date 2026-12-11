---
# approved: CU2: Principal — pack_apply instala los skills en el proyecto, con lo mismo que mostró el plan.
# TASK-264 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: pack_apply installs what the plan showed
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tools pack_plan, pack_apply)
spec_version: CU2-v1
trigger: "The user applies the pack after seeing the plan"
preconditions:
  - the project is initialized

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  plan_seen: false
  applied: false
  installed_matches_plan: false

success_postcondition:
  { op: eq, path: installed_matches_plan, value: true }
failure_postcondition:
  { op: eq, path: installed_matches_plan, value: false }

referenced_states:
  - plan_seen
  - applied
---

## Main flow

1. [see_plan] User: sees the plan from pack_plan.
   - effect: { plan_seen: true }
   - goto: 2
2. [run_pack_apply] User: asks for pack_apply → the server installs the skills into the project.
   - requires: { op: eq, path: plan_seen, value: true }
   - effect: { applied: true }
   - goto: 3
3. [skills_installed_as_planned] User: finds the skills installed in the project, the same ones the plan showed.
   - requires: { op: eq, path: applied, value: true }
   - effect: { installed_matches_plan: true }
   - goto: end_success
