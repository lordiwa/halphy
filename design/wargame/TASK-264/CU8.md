---
# approved: CU8: Fallo — confirmar con un texto distinto del de la vista previa se rechaza; hay que volver a pedir la vista previa.
# TASK-264 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU8
name: A confirmation that does not match the preview is rejected
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tool report_framework_bug)
spec_version: CU8-v1
trigger: "The user confirms with text different from the preview"
preconditions:
  - the user has a preview

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  confirm_tried: false
  rejected_new_preview_needed: false
  filed: false

success_postcondition:
  all:
    - { op: eq, path: rejected_new_preview_needed, value: true }
    - { op: eq, path: filed, value: false }
failure_postcondition:
  any:
    - { op: eq, path: filed, value: true }
    - { op: eq, path: rejected_new_preview_needed, value: false }

referenced_states:
  - confirm_tried
---

## Main flow

1. [confirm_with_different_text] User: confirms with text different from the one previewed.
   - effect: { confirm_tried: true }
   - goto: 2
2. [rejected_request_new_preview] User: the confirmation is rejected and they must request a new preview; nothing is filed.
   - requires: { op: eq, path: confirm_tried, value: true }
   - effect: { rejected_new_preview_needed: true }
   - goto: end_success
