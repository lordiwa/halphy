---
# approved: CU3: A report contains `pwd: /home/me/project` (a working-directory path) -> the path stays visible.
# TASK-265 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU3
name: A working-directory path after pwd stays visible
actor: Reporter
level: user_goal
scope: src/framework-bug-report.js scrubSecrets
spec_version: CU3-v1
trigger: "A framework bug report is filed with the working directory in it"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  report_has_pwd_path: false
  scrubbed: false
  path_visible: false

success_postcondition:
  all:
    - { op: eq, path: scrubbed, value: true }
    - { op: eq, path: path_visible, value: true }
failure_postcondition:
  all:
    - { op: eq, path: path_visible, value: false }

referenced_states:
  - report_has_pwd_path
  - scrubbed
---

## Main flow

1. [file_report_with_pwd_path] Reporter: files a report containing `pwd: /home/me/project`.
   - effect: { report_has_pwd_path: true }
   - goto: 2
2. [scrub_report] Scrubber: scrubs the report → the path `/home/me/project` stays visible.
   - requires: { op: eq, path: report_has_pwd_path, value: true }
   - effect: { scrubbed: true, path_visible: true }
   - goto: 3
3. [read_report] Maintainer: reads the report and sees `pwd: /home/me/project` as written.
   - requires: { op: eq, path: scrubbed, value: true }
   - goto: end_success
