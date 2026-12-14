---
id: scrubber-exemption-must-cover-only-the-token
problem: >-
  Adding exemptions to a secret scrubber (TASK-265) leaked secrets that main
  masked in four review rounds: each exemption that skipped the whole value span
  let whatever followed the allowed word through (a second word, the next line,
  the rest of a URL query, a connection string).
symptoms:
  - >-
    An exemption for a diagnostic shape (Unexpected token: <word>,
    sort_key=<id>, pwd: <path>) also shows text after the shape that main masked
  - >-
    Reviewer differential fuzz against the main version finds leaks that the
    hand-written negative tests pass, because those assert only that some
    [REDACTED: label appears
  - >-
    Each fix round closes the listed inputs and the next round finds the same
    class one separator further on
solution: >-
  Make an exemption keep visible ONLY the approved token and mask the rest of
  the original value span with the label main used; never let an exemption cross
  a line end; match key names exactly (case-sensitive, left boundary at line
  start where the case names one). Verify with a differential fuzz of old vs new
  over inputs the old version masks (count leaks, expect 0), and assert in
  negative tests that the secret substring is ABSENT, not merely that a mask
  label is present. Check timing against the existing best-of-N spec interleaved
  in one process.
tags:
  - scrubber
  - secrets
  - bug-report
  - review
  - fuzz
projects:
  - halphy
source_tier: T2
created_at: '2026-12-13T19:24:21.843Z'
last_seen_at: '2026-12-13T19:24:21.843Z'
---

