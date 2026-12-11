---
# approved: CU7: Un proyecto existente con la historia gigante de hoy -> una migración única la parte en piezas referenciadas sin perder nada (CU6 valida que todas las referencias resuelvan); RESUME FIRST funciona igual antes y después
# TASK-269 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU7
name: A one-time migration splits today's large history into referenced pieces without loss, all references resolve, and RESUME FIRST works the same
actor: Orchestrator
level: user_goal
scope: node bin/init.js --migrate-history
spec_version: CU7-v1
trigger: "An existing project with today's large inline history runs the migration once"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  migration_run: false
  pieces_written: false
  refs_verified: false
  data_lost: false
  resume_same: false

success_postcondition:
  all:
    - { op: eq, path: migration_run, value: true }
    - { op: eq, path: pieces_written, value: true }
    - { op: eq, path: refs_verified, value: true }
    - { op: eq, path: data_lost, value: false }
    - { op: eq, path: resume_same, value: true }
failure_postcondition:
  all:
    - { op: eq, path: data_lost, value: false }

referenced_states:
  - migration_run
  - pieces_written
  - refs_verified
---

## Main flow

1. [run_migration] Orchestrator: runs node bin/init.js --migrate-history once on the existing project.
   - effect: { migration_run: true }
   - goto: 2
2. [write_pieces] System: writes every history entry as a referenced detail piece (large entries split, never cut) and indexes it.
   - requires: { op: eq, path: migration_run, value: true }
   - effect: { pieces_written: true }
   - goto: 3
3. [verify_references] System: the CU6 sensor checks that every reference resolves.
   - requires: { op: eq, path: pieces_written, value: true }
   - effect: { refs_verified: true }
   - goto: 4
4. [resume_unchanged] Orchestrator: a new chat runs RESUME FIRST and gets the same result as before the migration.
   - requires: { op: eq, path: refs_verified, value: true }
   - effect: { resume_same: true }
   - goto: end_success

## Alternate flows

## Exception flows
