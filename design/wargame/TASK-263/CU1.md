---
# approved: CU1: Principal — en Claude Desktop con HALPHY_PROJECT_DIR configurado, el usuario usa el prompt init-project, responde y confirma; el modelo llama la tool init_project y se crean PROJECT.md, el backlog semilla y el bundle de sesión en esa carpeta.
# TASK-263 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU1
name: Init a project from Claude Desktop with HALPHY_PROJECT_DIR set
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (prompt init-project, tool init_project)
spec_version: CU1-v1
trigger: "The user opens a Claude Desktop chat with halphy-mcp configured and HALPHY_PROJECT_DIR pointing at an existing folder"
preconditions:
  - HALPHY_PROJECT_DIR points at an existing, not yet initialized folder

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  prompt_used: false
  answers_confirmed: false
  init_called: false
  project_md: false
  seed_backlog: false
  session_bundle: false

success_postcondition:
  all:
    - { op: eq, path: project_md, value: true }
    - { op: eq, path: seed_backlog, value: true }
    - { op: eq, path: session_bundle, value: true }
failure_postcondition:
  { op: eq, path: project_md, value: false }

referenced_states:
  - prompt_used
  - answers_confirmed
  - init_called
---

## Main flow

1. [use_init_project_prompt] User: picks the init-project prompt in Claude Desktop → the model starts the intake dialogue.
   - effect: { prompt_used: true }
   - goto: 2
2. [answer_and_confirm] User: answers the intake questions and confirms the playback → the answers are ready.
   - requires: { op: eq, path: prompt_used, value: true }
   - effect: { answers_confirmed: true }
   - goto: 3
3. [model_calls_init_project] User: the model calls the init_project tool with the confirmed answers → the server runs init against HALPHY_PROJECT_DIR.
   - requires: { op: eq, path: answers_confirmed, value: true }
   - effect: { init_called: true }
   - goto: 4
4. [artifacts_created] User: sees PROJECT.md, the seeded backlog and the session bundle created in that folder.
   - requires: { op: eq, path: init_called, value: true }
   - effect: { project_md: true, seed_backlog: true, session_bundle: true }
   - goto: end_success
