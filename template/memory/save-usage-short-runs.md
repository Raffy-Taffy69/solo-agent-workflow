---
name: save-usage-short-runs
description: "Short runs save the most — fix-ups as a new run, lead starts fresh after every merge, read only excerpts"
metadata:
  type: feedback
---

Three saving rules:
1. Fix-ups as a **new** `builder` run with a short brief instead of a message to the old run.
2. The lead starts fresh after every merge (at the latest after about 200 requests; handover via
   `docs/status.md`, then ask the owner for `/clear` — if he is there).
3. Read files only in excerpts (`grep`, `sed -n`, `jq`).

**Why:** Measuring the logs showed: almost all usage is re-reading the history on every request. The
cost grows roughly with the square of the run length; a few very long sessions caused most of it. A
tool for shortening command output covered only a small part and was removed again.

**How to apply:** Before every message to a running `builder`, ask: is this more than one sentence?
Then a new run. Wait loops and recurring queries cost the whole history on every pass.
Related: [[waiting-agent-hangs-silently]].
