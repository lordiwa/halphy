<!-- Moved verbatim out of CLAUDE.md (TASK-272). Loaded on demand: CLAUDE.md's trigger table names this file. "above"/"below" in this file may name a section that now lives in another file; see CLAUDE.md's trigger table. -->

## Testing: dangerous surface

### Dangerous surface (TASK-218, 2026-08-13 human decision)

With `tests-after` the default tier for all real work, "which tier did the Developer pick" stopped being a usable proxy for "was this handled with care" — a tier-based warning either fires on nearly everything (noise) or, if narrowed to `uat-only` alone, goes silent on the exact case that matters most (a schema/security/parsing/state-mutation change declared `tests-after`, i.e. the default). The replacement drops the tier and names the property that actually matters: does work on dangerous surface have the harm it could cause written down where a reviewer can check it?

**This section is the single place "dangerous surface" is defined.** Two independent consumers apply this same definition, by different means, and both cross-reference this section rather than repeating it: `src/task-store.js`'s `checkDangerousSurfaceMention` (a text-only, advisory, never-blocking heuristic run at ticket-creation time) and `agents/reviewer.md`'s Dangerous-surface gate (a mandatory HIGH-severity finding, judged against the real diff at review time). A change touches dangerous surface when it falls into one or more of:

1. **Security-sensitive logic** — authentication, authorization, secret handling, or sanitization/validation of untrusted input.
2. **Parsing** — interpreting untrusted or structurally-significant input (JSON/regex/format parsing of external or ticket-supplied content).
3. **Schema or state-schema changes** — `tasks/schema.json`, any other `*.schema.json`, or a change to the shape of a persisted state bundle.
4. **State mutation with real edge-risk** — a write to shared persisted state (`tasks/*.json`, `state/`, any real fs write path) where a partial, duplicated, or out-of-order write produces an incorrect state that is hard to detect after the fact.

These four carry forward the categories the retired `tdd` tier used to reserve (see the retired-tier note above) — nothing new is being invented, only re-anchored to a property that survives the tier collapse.

The two detections are NOT expected to agree case-by-case, and that is by design:
- **Text-only (ticket creation)** only has a precise keyword signal for category 3 ("schema") — the same corpus-measured, accepted false-positive rate (2/191 real tickets, both confirmed false positives on inspection) documented in `checkDangerousSurfaceMention`'s own doc comment. The other three categories have no comparably precise keyword signal and are left entirely to the reviewer's real-diff judgement below. It fires regardless of the ticket's declared `verification_tier` — there is no tier this check exempts anymore.
- **Real-diff (review time)** judges the actual touched files against all four categories, not a keyword match. This is the binding check.

**Concreteness criterion for the named harm** (both consumers apply this, so a reviewer can check it without guessing): the harm must name an **observable consequence on data, state, or a user** — not restate the test's own assertion.
- Qualifies: "evita que un pago duplicado se registre dos veces si la red falla justo después del commit" — names the consequence (a duplicate charge).
- Does NOT qualify: "evita que la función devuelva mal el resultado" — this only restates "the assertion checks the return value"; no data/state/user consequence is named.
