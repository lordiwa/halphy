---
# approved: CU9: Fallo — un reporte con un token o una clave muestra ese secreto tapado en la vista previa y en lo publicado.
# TASK-264 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU9
name: Secrets in a report are masked in the preview and in what is published
actor: User
level: user_goal
scope: halphy portable MCP server dist/halphy-mcp.cjs (tool report_framework_bug)
spec_version: CU9-v1
trigger: "The user reports a bug whose details include a token or a key"
preconditions:
  - the bug details include a token or a key

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  previewed: false
  secret_masked_in_preview: false
  published: false
  secret_masked_in_published: false

success_postcondition:
  all:
    - { op: eq, path: secret_masked_in_preview, value: true }
    - { op: eq, path: secret_masked_in_published, value: true }
failure_postcondition:
  any:
    - { op: eq, path: secret_masked_in_preview, value: false }
    - { op: eq, path: secret_masked_in_published, value: false }

referenced_states:
  - previewed
  - published
---

## Main flow

1. [preview_report_with_secret] User: requests the preview of a report that contains a token.
   - effect: { previewed: true, secret_masked_in_preview: true }
   - goto: 2
2. [confirm_report_with_secret] User: confirms it → the report is published or saved.
   - requires: { op: eq, path: previewed, value: true }
   - effect: { published: true }
   - goto: 3
3. [secret_masked_everywhere] User: the token appears masked in both the preview and what was published.
   - requires: { op: eq, path: published, value: true }
   - effect: { secret_masked_in_published: true }
   - goto: end_success
