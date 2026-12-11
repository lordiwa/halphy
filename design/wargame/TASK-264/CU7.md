---
# approved: CU7: Alternativo — confirmar sin gh instalado o sin sesión guarda el reporte en .claude/framework-bug-reports/ del proyecto y dice dónde y por qué.
# TASK-264 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU7
name: Without gh the confirmed report is saved in the project with where and why
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tool report_framework_bug)
spec_version: CU7-v1
trigger: "The user confirms a previewed report where gh is missing or not logged in"
preconditions:
  - gh is not installed or not logged in
  - the user has a preview

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  confirmed: false
  saved_in_project: false
  told_where_and_why: false

success_postcondition:
  all:
    - { op: eq, path: saved_in_project, value: true }
    - { op: eq, path: told_where_and_why, value: true }
failure_postcondition:
  any:
    - { op: eq, path: saved_in_project, value: false }
    - { op: eq, path: told_where_and_why, value: false }

referenced_states:
  - confirmed
---

## Main flow

1. [confirm_without_gh] User: confirms the previewed report; gh is not installed.
   - effect: { confirmed: true }
   - goto: 2
2. [saved_locally_with_reason] User: the report is saved in .claude/framework-bug-reports/ of the project and is told where and why.
   - requires: { op: eq, path: confirmed, value: true }
   - effect: { saved_in_project: true, told_where_and_why: true }
   - goto: end_success

## Alternate flows

- 1a. condition: gh is installed but has no session
  - anchor: 1
  - 1a1. [confirm_with_gh_logged_out] User: confirms the previewed report; gh has no session.
    - effect: { confirmed: true }
    - goto: 2
