---
# approved: CU7: After a scrub call returns, the scrubber keeps no reference to that call text or its closer/word-end cache entries (bcCache).
# TASK-279 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU7
name: The scrubber keeps nothing from a call after it returns
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU7-v1
trigger: "A framework bug report is scrubbed"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  call_started: false
  call_returned: false
  text_reference_kept: false
  cache_entries_kept: false

success_postcondition:
  all:
    - { op: eq, path: call_returned, value: true }
    - { op: eq, path: text_reference_kept, value: false }
    - { op: eq, path: cache_entries_kept, value: false }
failure_postcondition:
  any:
    - { op: eq, path: text_reference_kept, value: true }
    - { op: eq, path: cache_entries_kept, value: true }

referenced_states:
  - call_started
  - call_returned
---

## Main flow

1. [start_scrub_call] Reporter: files a report and the scrub call starts → the scrubber holds the call text and fills its closer/word-end cache (bcCache).
   - effect: { call_started: true, text_reference_kept: true, cache_entries_kept: true }
   - goto: 2
2. [scrub_call_returns] Scrubber: the scrub call returns → the scrubber keeps no reference to the call text or its cache entries.
   - requires: { op: eq, path: call_started, value: true }
   - effect: { call_returned: true, text_reference_kept: false, cache_entries_kept: false }
   - goto: 3
3. [inspect_scrubber_after_return] Maintainer: inspects the scrubber after the call returned and finds nothing kept.
   - requires: { op: eq, path: call_returned, value: true }
   - goto: end_success
