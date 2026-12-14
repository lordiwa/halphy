---
id: stop-hook-context-window-size-unreliable
problem: >-
  A Stop hook that computes context use as transcript tokens /
  context_window.context_window_size from its own input judged a terminal
  session at 19% while Claude Code itself showed 47-50%, so the 35% pause never
  fired (TASK-271 UAT).
symptoms:
  - >-
    The statusline shows the session above the threshold but the Stop hook stays
    silent (stop_hook_summary hasOutput false)
  - >-
    The Stop input carries context_window_size 1000000 for a model whose real
    window is far smaller (claude-haiku-5-5 measured ~400K)
  - No context-checkpoint.json is written although the bar is past the threshold
solution: >-
  Do not trust the window size in hook input alone. When the statusline has a
  reading for the same session (its used_percentage, persisted as .pct-<id>),
  take the higher of that and the own measurement. Treat a .pct far older than
  the transcript as stale but let a stale high reading only hold (no pause, no
  re-arm), never re-arm; clear .pct/.flush in PreCompact and keep the
  once-per-crossing sentinel so a failed compaction does not repeat the notice.
  Verify in a real terminal: unit probes with a hand-picked window size cannot
  catch this.
tags:
  - context-monitor
  - hooks
  - stop-hook
  - statusline
  - uat
projects:
  - halphy
source_tier: T2
created_at: '2026-12-13T04:20:47.397Z'
last_seen_at: '2026-12-13T04:20:47.397Z'
---

