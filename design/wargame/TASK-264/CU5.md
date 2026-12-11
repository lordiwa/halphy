---
# approved: CU5: Principal — report_framework_bug sin confirmar devuelve el texto del issue ya limpio de secretos; no sale nada a GitHub.
# TASK-264 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU5
name: report_framework_bug without confirmation returns a scrubbed preview and sends nothing
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tool report_framework_bug)
spec_version: CU5-v1
trigger: "The user asks to report a Halphy bug without confirming"
preconditions:
  - the bug details are filled in

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  preview_requested: false
  preview_shown: false
  sent_to_github: false

success_postcondition:
  all:
    - { op: eq, path: preview_shown, value: true }
    - { op: eq, path: sent_to_github, value: false }
failure_postcondition:
  any:
    - { op: eq, path: sent_to_github, value: true }
    - { op: eq, path: preview_shown, value: false }

referenced_states:
  - preview_requested
---

## Main flow

1. [request_bug_preview] User: calls report_framework_bug without confirming.
   - effect: { preview_requested: true }
   - goto: 2
2. [see_scrubbed_preview] User: sees the issue text already scrubbed of secrets; nothing leaves for GitHub.
   - requires: { op: eq, path: preview_requested, value: true }
   - effect: { preview_shown: true }
   - goto: end_success
