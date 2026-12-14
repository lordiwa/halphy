---
id: differential-fuzz-grammar-needs-the-neighbouring-passes-atoms
problem: >-
  A regression in a multi-pass text scrubber survived two review rounds and
  millions of differential fuzz cases because the fuzz grammar had no atom for
  the input feature that made two passes disagree (a lone carriage return next
  to a glued key head). A fuzz only finds what its grammar can spell.
symptoms:
  - >-
    Differential fuzz against the previous version reports zero regressions for
    several rounds, then a directed grammar finds hundreds of hits with one
    shared feature
  - >-
    A wider mask in an early sequential pass hides the text a later pass keyed
    on, so the later pass silently stops masking its own value
  - >-
    Each fix for a review finding introduces the next finding: a rescan fixes a
    leak and adds a quadratic, a bounded check fixes the quadratic and keeps
    another
solution: >-
  When a change widens what one pass masks, list every later pass that reads the
  rewritten text and add that pass's trigger atoms to the fuzz grammar next to
  the new ones: its key heads glued to the new value, every line-break form it
  treats specially (lone CR, CRLF, LF CR), odd whitespace, quotes and
  continuation characters. Prefer adding the new masks as their own pass over
  the original text so earlier passes stay byte-identical to the previous
  version; then the masked set is a superset by construction and the fuzz only
  has to confirm it. For every new lookahead, add its adversarial repeat to the
  timing test in the same commit, and check the timing lock has margin (a
  reading near the budget on the regressed version locks nothing on a faster
  machine).
tags:
  - secret-scrubber
  - differential-fuzz
  - fuzz-grammar
  - multi-pass
  - regression
  - quadratic
  - review-loop
projects:
  - halphy
source_tier: T2
created_at: '2026-12-14T17:08:05.522Z'
last_seen_at: '2026-12-14T17:08:05.522Z'
---

