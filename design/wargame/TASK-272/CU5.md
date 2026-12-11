---
# approved: CU5: Comparar antes y después -> ninguna regla se perdió (texto movido sin reescribir); los guards en código no cambian; los doc-lock specs que leen CLAUDE.md siguen verdes o se reapuntan al archivo nuevo
# TASK-272 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU5
name: Before vs after - no rule lost, code guards unchanged, doc-lock specs green or repointed
actor: Reviewer
level: user_goal
scope: CLAUDE.md before/after split
spec_version: CU5-v1
trigger: "Someone compares the rules before and after the split"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  compared: false
  no_rule_lost: false
  guards_unchanged: false
  doc_locks_green: false

success_postcondition:
  all:
    - { op: eq, path: no_rule_lost, value: true }
    - { op: eq, path: guards_unchanged, value: true }
    - { op: eq, path: doc_locks_green, value: true }
failure_postcondition:
  all:
    - { op: eq, path: compared, value: true }
    - { op: eq, path: no_rule_lost, value: false }

referenced_states:
  - compared
  - no_rule_lost
  - guards_unchanged
---

## Main flow

1. [compare_rules] Reviewer: compares every rule of the old CLAUDE.md against the core plus docs/rules/.
   - effect: { compared: true }
   - goto: 2
2. [confirm_moved_not_deleted] Reviewer: every rule was moved without rewriting, none deleted.
   - requires: { op: eq, path: compared, value: true }
   - effect: { no_rule_lost: true }
   - goto: 3
3. [confirm_guards_unchanged] Reviewer: the guards in code did not change.
   - requires: { op: eq, path: no_rule_lost, value: true }
   - effect: { guards_unchanged: true }
   - goto: 4
4. [confirm_doc_locks] Reviewer: the doc-lock specs that read CLAUDE.md stay green or were repointed to the new file.
   - requires: { op: eq, path: guards_unchanged, value: true }
   - effect: { doc_locks_green: true }
   - goto: end_success

## Alternate flows

## Exception flows
