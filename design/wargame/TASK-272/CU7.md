---
# approved: CU7: Otros archivos (agents, skills, commands, docs) citan "CLAUDE.md's X section" -> la cita sigue llevando a la regla (reapuntada al archivo nuevo o el núcleo dice dónde quedó)
# TASK-272 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU7
name: A citation of a CLAUDE.md section in agents, skills, commands or docs still leads to the rule
actor: Developer
level: user_goal
scope: citations in agents/skills/commands/docs
spec_version: CU7-v1
trigger: "Someone follows a citation like CLAUDE.md X section"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  citation_followed: false
  rule_found: false

success_postcondition:
  all:
    - { op: eq, path: citation_followed, value: true }
    - { op: eq, path: rule_found, value: true }
failure_postcondition:
  all:
    - { op: eq, path: citation_followed, value: true }
    - { op: eq, path: rule_found, value: false }

referenced_states:
  - citation_followed
---

## Main flow

1. [follow_citation] Developer: follows a citation of a CLAUDE.md section from an agent, skill, command or doc.
   - effect: { citation_followed: true }
   - goto: 2
2. [reach_rule] Developer: the citation leads to the rule, either repointed to the docs/rules/ file or because the core says where it went.
   - requires: { op: eq, path: citation_followed, value: true }
   - effect: { rule_found: true }
   - goto: end_success

## Alternate flows

## Exception flows
