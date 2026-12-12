---
# approved: CU5: Nada más cambia en las tres páginas: ningún otro texto, diseño ni comportamiento.
# TASK-277 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU5
name: Nothing else changes on the three pages
actor: Visitor
level: user_goal
scope: docs/
spec_version: CU5-v1
trigger: "A visitor compares the pages with the previous version"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  home_same: false
  skills_same: false
  releases_same: false

success_postcondition:
  all:
    - { op: eq, path: home_same, value: true }
    - { op: eq, path: skills_same, value: true }
    - { op: eq, path: releases_same, value: true }
failure_postcondition:
  all:
    - { op: eq, path: home_same, value: true }

referenced_states:
  - home_same
  - skills_same
---

## Main flow

1. [check_home] Visitor: finds the rest of the home as before.
   - effect: { home_same: true }
   - goto: 2
2. [check_skills] Visitor: finds skills.html as before.
   - requires: { op: eq, path: home_same, value: true }
   - effect: { skills_same: true }
   - goto: 3
3. [check_releases] Visitor: finds the older release entries and layout as before.
   - requires: { op: eq, path: skills_same, value: true }
   - effect: { releases_same: true }
   - goto: end_success

## Alternate flows

## Exception flows
