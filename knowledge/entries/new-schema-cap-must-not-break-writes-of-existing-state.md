---
id: new-schema-cap-must-not-break-writes-of-existing-state
problem: >-
  TASK-268 added maxLength 2000 to handoff_summary/next_action in the bundle
  schema. Every lifecycle writer (pauseSession, loop-auth, loop-checkpoint,
  operating-mode, bundle-compaction) spreads the existing bundle before writing,
  so a bundle that was valid before the commit (this repo reached ~2,630 chars)
  would throw E_BUNDLE_INVALID on its next write and brick the session. No test
  covered the cap and the schema description still said the fields were
  uncapped. Caught as HIGH by a fresh review, not by the 1467-test suite.
symptoms:
  - A new maxLength/maxItems/enum lands on persisted state with all tests green
  - >-
    Writers that spread the stored object start failing only on old data in the
    wild
  - 'The schema description still claims the old, looser contract'
solution: >-
  When tightening a schema on persisted state, give pre-existing data a defined
  path before shipping: here writeBundleSession exempts an over-cap value
  identical to the one already on disk (inherited, unchanged) while a new or
  changed over-cap value still fails with a typed error naming the remedy. Add
  one test that writes through a lifecycle caller on an old-shape fixture, and
  update the schema description in the same commit. Also seen in the same
  ticket: a "written once" store needs exclusive create (existence check under
  the lock + retry), and a regression test for a retry path must force the
  collision, or it never runs the code it claims to protect.
tags:
  - state
  - schema
  - migration
  - dangerous-surface
  - review
projects:
  - halphy
source_tier: T2
created_at: '2026-12-11T03:29:49.513Z'
last_seen_at: '2026-12-11T03:29:49.513Z'
---

