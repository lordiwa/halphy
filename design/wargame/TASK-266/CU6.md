---
# approved: CU6: El sitio de hivemind (hivemind-ef84a.web.app) queda dado de baja (ya hecho y verificado el 2026-12-10).
# TASK-266 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU6
name: The hivemind site is taken down
actor: Visitor
level: user_goal
scope: Firebase hosting site hivemind-ef84a
spec_version: CU6-v1
trigger: "Someone opens hivemind-ef84a.web.app"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  hivemind_disabled: false
  visitor_sees_no_site: false

success_postcondition:
  all:
    - { op: eq, path: hivemind_disabled, value: true }
    - { op: eq, path: visitor_sees_no_site, value: true }
failure_postcondition:
  all:
    - { op: eq, path: hivemind_disabled, value: true }

referenced_states:
  - hivemind_disabled
---

## Main flow

1. [site_disabled] Human: the hivemind hosting site has been disabled.
   - effect: { hivemind_disabled: true }
   - goto: 2
2. [open_hivemind] Visitor: opens hivemind-ef84a.web.app and gets no site.
   - requires: { op: eq, path: hivemind_disabled, value: true }
   - effect: { visitor_sees_no_site: true }
   - goto: end_success

## Alternate flows

## Exception flows
