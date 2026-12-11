---
# approved: CU2: A mitad del trabajo el orquestador necesita una regla situacional (Workflow paso a paso, cierre de ticket, wargaming/Wrecker, UAT y requires_uat, tier y budget de tests, qué comando correr, dangerous surface, empty-result, retiro de tests, modelos por agente) -> la tabla nombra el archivo de docs/rules/, lo lee en ese momento y aplica la regla igual que hoy
# TASK-272 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU2
name: A situational rule is read from the docs/rules file the trigger table names and applied as today
actor: Orchestrator
level: user_goal
scope: CLAUDE.md trigger table + docs/rules/
spec_version: CU2-v1
trigger: "Mid-work the orchestrator needs a situational rule"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  needs_rule: false
  file_named: false
  file_read: false
  rule_applied_as_today: false

success_postcondition:
  all:
    - { op: eq, path: file_named, value: true }
    - { op: eq, path: file_read, value: true }
    - { op: eq, path: rule_applied_as_today, value: true }
failure_postcondition:
  all:
    - { op: eq, path: rule_applied_as_today, value: false }

referenced_states:
  - needs_rule
  - file_named
  - file_read
---

## Main flow

1. [hit_situation] Orchestrator: reaches a situation (workflow step, ticket close, wargaming/Wrecker, UAT and requires_uat, test tier and budget, which test command, dangerous surface, empty-result, test retirement, per-agent models).
   - effect: { needs_rule: true }
   - goto: 2
2. [look_up_trigger] Orchestrator: the trigger table names the docs/rules/ file for that situation.
   - requires: { op: eq, path: needs_rule, value: true }
   - effect: { file_named: true }
   - goto: 3
3. [read_rule_file] Orchestrator: reads that file at that moment.
   - requires: { op: eq, path: file_named, value: true }
   - effect: { file_read: true }
   - goto: 4
4. [apply_rule] Orchestrator: applies the rule the same as today.
   - requires: { op: eq, path: file_read, value: true }
   - effect: { rule_applied_as_today: true }
   - goto: end_success

## Alternate flows

## Exception flows
