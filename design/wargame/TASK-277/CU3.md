---
# approved: CU3: releases.html lista v0.25.0, v0.24.0, v0.23.0 y v0.22.0 encima de v0.21.0, cada una resumida desde CHANGELOG.md, en inglés y español.
# TASK-277 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: Release notes list 0.25.0 to 0.22.0 above 0.21.0 in EN and ES
actor: Visitor
level: user_goal
scope: docs/
spec_version: CU3-v1
trigger: "A visitor opens the release notes"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  releases_open: false
  new_entries_en: false
  new_entries_es: false

success_postcondition:
  all:
    - { op: eq, path: releases_open, value: true }
    - { op: eq, path: new_entries_en, value: true }
    - { op: eq, path: new_entries_es, value: true }
failure_postcondition:
  all:
    - { op: eq, path: releases_open, value: true }

referenced_states:
  - releases_open
  - new_entries_en
---

## Main flow

1. [open_releases] Visitor: opens releases.html.
   - effect: { releases_open: true }
   - goto: 2
2. [read_new_en] Visitor: reads v0.25.0, v0.24.0, v0.23.0 and v0.22.0 above v0.21.0 in English.
   - requires: { op: eq, path: releases_open, value: true }
   - effect: { new_entries_en: true }
   - goto: 3
3. [read_new_es] Visitor: switches to Spanish and reads the same entries.
   - requires: { op: eq, path: new_entries_en, value: true }
   - effect: { new_entries_es: true }
   - goto: end_success

## Alternate flows

## Exception flows
