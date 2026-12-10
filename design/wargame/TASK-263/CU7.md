---
# approved: CU7: Fallo — load_skill con un nombre inexistente o con traversal (../../secrets) devuelve error con la lista de nombres válidos y no lee nada fuera del directorio de skills.
# TASK-263 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU7
name: load_skill with an unknown or traversal name errors with the valid names and reads nothing outside skills
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tool load_skill)
spec_version: CU7-v1
trigger: "load_skill is called with a name that is not a skill"
preconditions:
  - the skills directory holds a known list of skills

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  called: false
  error_lists_valid_names: false
  read_outside_skills: false

success_postcondition:
  all:
    - { op: eq, path: error_lists_valid_names, value: true }
    - { op: eq, path: read_outside_skills, value: false }
failure_postcondition:
  any:
    - { op: eq, path: read_outside_skills, value: true }
    - { op: eq, path: error_lists_valid_names, value: false }

referenced_states:
  - called
---

## Main flow

1. [load_skill_unknown_name] User: calls load_skill with a name that does not exist → the server checks it against the skill list.
   - effect: { called: true }
   - goto: 2
2. [error_with_valid_names] User: gets an error listing the valid skill names; nothing outside the skills directory is read.
   - requires: { op: eq, path: called, value: true }
   - effect: { error_lists_valid_names: true }
   - goto: end_success

## Alternate flows

- 1a. condition: the name is a traversal such as ../../secrets
  - anchor: 1
  - 1a1. [load_skill_traversal_name] User: calls load_skill with ../../secrets → the server checks it against the skill list.
    - effect: { called: true }
    - goto: 2
