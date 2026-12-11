---
# approved: CU3: skills.html y releases.html cargan con la misma identidad nueva y los links entre páginas funcionan.
# TASK-266 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: skills and releases pages share the new identity and cross-links work
actor: Visitor
level: user_goal
scope: docs/skills.html, docs/releases.html
spec_version: CU3-v1
trigger: "A visitor follows a link from the home to skills.html or releases.html"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  skills_loaded_new_identity: false
  releases_loaded_new_identity: false
  links_work: false

success_postcondition:
  all:
    - { op: eq, path: skills_loaded_new_identity, value: true }
    - { op: eq, path: releases_loaded_new_identity, value: true }
    - { op: eq, path: links_work, value: true }
failure_postcondition:
  all:
    - { op: eq, path: skills_loaded_new_identity, value: true }

referenced_states:
  - skills_loaded_new_identity
  - releases_loaded_new_identity
---

## Main flow

1. [open_skills] Visitor: follows Skills & Packs from the home; skills.html loads with the new identity.
   - effect: { skills_loaded_new_identity: true }
   - goto: 2
2. [open_releases] Visitor: follows Release notes; releases.html loads with the new identity.
   - requires: { op: eq, path: skills_loaded_new_identity, value: true }
   - effect: { releases_loaded_new_identity: true }
   - goto: 3
3. [back_home] Visitor: uses the header links to move between the three pages and every link lands on the right page.
   - requires: { op: eq, path: releases_loaded_new_identity, value: true }
   - effect: { links_work: true }
   - goto: end_success

## Alternate flows

## Exception flows
