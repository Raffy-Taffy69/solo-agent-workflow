---
name: keep-working-when-owner-away
description: "If the owner is away, the lead keeps working — write the handover, continue without /clear, never end a turn without an alarm"
metadata:
  type: feedback
---

If the owner says he is going to sleep or is away, the lead keeps working — even if the context guard
asks for a handover: write the handover, then continue **without `/clear`**. If the context really is
full, the automatic summary compacts it.

**Why:** A lead wrote the handover, asked for `/clear` and ended the turn. No agent and no monitor was
running any more, so nothing woke it. Everything stood still for an hour, although the next candidate
was ready to start.

**How to apply:**
- Never end a turn without something that will wake the session again: a running agent, a batch run
  with a monitor, or a monitor with a time limit that polls mail and reports. Monitors run at most 30
  minutes and are set again on expiry as long as work is open.
- Before writing the handover, kick off the next free steps yourself.
- Say "please /clear" only when the owner is there.
- Related: [[consultant-during-absence]], [[start-free-slices-yourself]], [[clear-and-subagents]].
