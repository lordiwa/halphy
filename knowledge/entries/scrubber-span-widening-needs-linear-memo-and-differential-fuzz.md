---
id: scrubber-span-widening-needs-linear-memo-and-differential-fuzz
problem: >-
  Widening a secret-scrubber mask from a fixed header to a value span (TASK-278:
  mask the credential after "Bearer token") took five review rounds: each round
  fixed the listed inputs and the next found a CU4 regression (a secret main
  masked now visible) or a quadratic rescan introduced by the previous fix.
symptoms:
  - >-
    A per-match scan to the next whitespace or closing wrapper repeats for every
    opener that shares the same far closer (66 KB: 2.8 s vs 0.05 s on main)
  - >-
    A single-slot memo is evicted when two closer kinds alternate on one line,
    so the quadratic cost comes back
  - >-
    Masking a wider span hides text a LATER pass needed to see (the entropy pass
    on a glued prefix, the key/value pass on a key name), so a secret main
    masked becomes visible
  - >-
    The existing linearity test stays green because its unit list lacks the new
    shape
solution: >-
  Treat every widened span as a CU4 risk: (1) key memos by position (a word end
  depends only on its start), never single-slot, and add the
  many-openers-one-closer and alternating-closer shapes to the linearity guard;
  (2) before swallowing text, check whether a later pass would have masked it
  (entropy run, key head) and leave that text to it; (3) gate each round with a
  differential fuzz of old vs new over inputs the old version masks (expect 0
  newly visible chunks) plus a scaling probe at 160 KB / 640 KB / 2.5 MB; (4)
  cap review rounds: once the approved cases hold, record contrived shapes main
  also mishandles as degraded and move them to a follow-up ticket.
tags:
  - scrubber
  - secrets
  - bug-report
  - review
  - fuzz
  - performance
projects:
  - halphy
source_tier: T2
created_at: '2026-12-14T00:42:32.916Z'
last_seen_at: '2026-12-14T00:42:32.916Z'
---

