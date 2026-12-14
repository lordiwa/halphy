---
id: extend-a-scrubber-as-a-union-of-masks-not-a-chain
problem: >-
  Adding new secret forms to a sequential regex scrubber (each pass rewrites the
  text the next pass reads) kept leaking things the old scrubber masked: every
  new pass changed what later legacy passes saw, and every ordering fix opened
  another leak. TASK-275 needed six review rounds; rounds 1-3 and 5 each found a
  "rule 1" regression of this kind.
symptoms:
  - >-
    A new form pass placed before or after the legacy passes makes a
    previously-masked input leak.
  - >-
    Fixes take the shape of ordering hacks (carry a key forward, keep a tail,
    run block X before Y).
  - >-
    A shared helper (valueSpan, nextValueLine) gains extensions for new forms
    and silently changes legacy behaviour.
solution: >-
  Run the frozen legacy scrubber byte-faithfully as one unit on the ORIGINAL
  text and map its edits back to original ranges; run each new form pass
  independently on the original text returning ranges; mask the union.
  Exceptions that unmask (e.g. a legible scheme word) are applied at union
  level, removing only that exact range. Keep a frozen copy of the old scrubber
  as a test fixture and guard with a character-level subset assertion (every
  char the old one masks is masked by the new one) over a differential fuzz that
  includes \r, \, # and quote shapes.
tags:
  - scrubbing
  - secrets
  - regression
  - design
projects:
  - halphy
created_at: '2026-12-12T01:49:47.674Z'
last_seen_at: '2026-12-12T01:49:47.675Z'
source_tier: T1
---
Linear-time note: every new manual scan needs a 640 KB vs 160 KB ratio check, and "no further match after p" results must be cached, or repeated heads rescan to the end of text (R2-H7, R3-H7, R4-H3, R4-M1).
