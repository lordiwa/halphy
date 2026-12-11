---
# approved: CU4: Registrar una decisión, un resultado de subagente o un cierre -> se escribe un archivo chico nuevo + una línea en el índice; ningún archivo existente crece sin límite
# TASK-268 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU4
name: Recording a decision, subagent result or close writes one new small file plus one index line; no existing file grows without bound
actor: Orchestrator
level: user_goal
scope: node bin/init.js --record-history (src/history-store.js)
spec_version: CU4-v1
trigger: "The orchestrator records a decision, a subagent result or a close"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  record_submitted: false
  new_detail_files: 0
  index_lines_added: 0
  existing_file_grew_unbounded: false

success_postcondition:
  all:
    - { op: eq, path: record_submitted, value: true }
    - { op: eq, path: new_detail_files, value: 1 }
    - { op: eq, path: index_lines_added, value: 1 }
    - { op: eq, path: existing_file_grew_unbounded, value: false }
failure_postcondition:
  all:
    - { op: eq, path: record_submitted, value: true }
    - { op: eq, path: existing_file_grew_unbounded, value: false }

referenced_states:
  - record_submitted
  - new_detail_files
---

## Main flow

1. [submit_record] Orchestrator: submits one record (kind decision, subagent_result or close) with node bin/init.js --record-history.
   - effect: { record_submitted: true }
   - goto: 2
2. [write_detail_file] System: writes one new small detail file state/history/<YYYY-MM>/<id>.json; no existing file is appended to.
   - requires: { op: eq, path: record_submitted, value: true }
   - effect: { new_detail_files: { inc: 1 } }
   - goto: 3
3. [add_index_line] System: adds one line referencing that file to the bounded index (oldest lines roll into their period index).
   - requires: { op: eq, path: new_detail_files, value: 1 }
   - effect: { index_lines_added: { inc: 1 } }
   - goto: end_success

## Alternate flows

## Exception flows
