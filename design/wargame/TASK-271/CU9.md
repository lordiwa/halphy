---
# approved: CU9: La sesión cruza el umbral de 35% (en la terminal o en la app de escritorio) -> halphy guarda el handoff en el bundle y avisa 'pausá con /clear, o compactá'; una sola vez por cruce
# TASK-271 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU9
name: Crossing the 35% context threshold saves the handoff and warns once
actor: Session
level: user_goal
scope: context-monitor/
spec_version: CU9-v1
trigger: "A turn ends with context use at or above 35%, in the terminal or the desktop app"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  over_threshold: false
  handoff_saved: false
  notices: 0
  notified_this_crossing: false

success_postcondition:
  all:
    - { op: eq, path: over_threshold, value: true }
    - { op: eq, path: handoff_saved, value: true }
    - { op: eq, path: notices, value: 1 }
failure_postcondition:
  all:
    - { op: eq, path: notices, value: 0 }

referenced_states:
  - over_threshold
  - handoff_saved
  - notified_this_crossing
---

## Main flow

1. [cross_threshold] Session: a turn ends with context use at or above 35%.
   - effect: { over_threshold: true }
   - goto: 2
2. [save_handoff] halphy: saves the handoff in the session bundle.
   - requires: { op: eq, path: over_threshold, value: true }
   - effect: { handoff_saved: true }
   - goto: 3
3. [warn_pause] halphy: tells the human "pausá con /clear, o compactá".
   - requires: { op: eq, path: handoff_saved, value: true }
   - effect: { notices: { inc: 1 }, notified_this_crossing: true }
   - goto: 4
4. [next_turn_still_over] Session: another turn ends still at or above 35% → halphy stays silent (once per crossing).
   - requires: { op: eq, path: notified_this_crossing, value: true }
   - goto: end_success
