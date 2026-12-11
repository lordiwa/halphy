---
# approved: CU7: skills.html y releases.html llevan el mismo estilo más marcado y los links entre las tres páginas funcionan.
# TASK-276 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU7
name: skills and releases share the sharper style and cross-links work
actor: Visitor
level: user_goal
scope: docs/skills.html, docs/releases.html
spec_version: CU7-v1
trigger: "A visitor follows a link from the home to the other pages"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  skills_sharp: false
  releases_sharp: false
  links_work: false

success_postcondition:
  all:
    - { op: eq, path: skills_sharp, value: true }
    - { op: eq, path: releases_sharp, value: true }
    - { op: eq, path: links_work, value: true }
failure_postcondition:
  all:
    - { op: eq, path: skills_sharp, value: true }

referenced_states:
  - skills_sharp
  - releases_sharp
---

## Main flow

1. [open_skills] Visitor: opens skills.html from the home; it has the sharper style.
   - effect: { skills_sharp: true }
   - goto: 2
2. [open_releases] Visitor: opens releases.html; it has the sharper style.
   - requires: { op: eq, path: skills_sharp, value: true }
   - effect: { releases_sharp: true }
   - goto: 3
3. [back_home] Visitor: moves between the three pages with the header links and lands on the right page each time.
   - requires: { op: eq, path: releases_sharp, value: true }
   - effect: { links_work: true }
   - goto: end_success

## Alternate flows

## Exception flows
