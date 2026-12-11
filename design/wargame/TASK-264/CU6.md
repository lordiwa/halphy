---
# approved: CU6: Principal — confirmar ese mismo reporte lo publica en lordiwa/halphy/issues y devuelve la URL del issue.
# TASK-264 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU6
name: Confirming the previewed report files it and returns the URL
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tool report_framework_bug)
spec_version: CU6-v1
trigger: "The user confirms the report they just previewed"
preconditions:
  - gh is installed and logged in
  - the user has a preview

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  preview_seen: false
  confirmed: false
  issue_url_returned: false

success_postcondition:
  { op: eq, path: issue_url_returned, value: true }
failure_postcondition:
  { op: eq, path: issue_url_returned, value: false }

referenced_states:
  - preview_seen
  - confirmed
---

## Main flow

1. [see_preview] User: sees the scrubbed preview.
   - effect: { preview_seen: true }
   - goto: 2
2. [confirm_same_report] User: confirms that same report → the server files it on lordiwa/halphy/issues.
   - requires: { op: eq, path: preview_seen, value: true }
   - effect: { confirmed: true }
   - goto: 3
3. [get_issue_url] User: gets the URL of the created issue.
   - requires: { op: eq, path: confirmed, value: true }
   - effect: { issue_url_returned: true }
   - goto: end_success
