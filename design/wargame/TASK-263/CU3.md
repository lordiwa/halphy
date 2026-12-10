---
# approved: CU3: Alternativo — init_project sobre un proyecto ya inicializado devuelve un resumen sin pisar PROJECT.md ni duplicar el backlog.
# TASK-263 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: init_project on an already initialized project is idempotent
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tool init_project)
spec_version: CU3-v1
trigger: "The model calls init_project on a folder that already has PROJECT.md"
preconditions:
  - the project folder is already initialized (PROJECT.md and seeded backlog exist)

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  init_called: false
  summary_returned: false
  project_md_overwritten: false
  backlog_duplicated: false

success_postcondition:
  all:
    - { op: eq, path: summary_returned, value: true }
    - { op: eq, path: project_md_overwritten, value: false }
    - { op: eq, path: backlog_duplicated, value: false }
failure_postcondition:
  any:
    - { op: eq, path: project_md_overwritten, value: true }
    - { op: eq, path: backlog_duplicated, value: true }

referenced_states:
  - init_called
---

## Main flow

1. [call_init_project_again] User: the model calls init_project on the already initialized folder → the server detects PROJECT.md.
   - effect: { init_called: true }
   - goto: 2
2. [summary_without_changes] User: gets a summary back; PROJECT.md is untouched and the backlog is not duplicated.
   - requires: { op: eq, path: init_called, value: true }
   - effect: { summary_returned: true }
   - goto: end_success
