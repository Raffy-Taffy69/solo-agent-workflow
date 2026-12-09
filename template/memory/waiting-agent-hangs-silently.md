---
name: waiting-agent-hangs-silently
description: "If an agent reports \"waiting on its own background work\", it may hang silently for hours — follow up yourself once its test run has ended"
metadata:
  type: feedback
---

**Why:** A `builder` reported "waiting on its own background work". Its test run was green in the
morning; after that it waited for a counter-check it never started itself. It was only noticed in the
late afternoon — about seven hours lost. Such an intermediate message does not come again.

**How to apply:**
- As soon as the test-slot log shows "free" for this run, or at the latest after a second identical
  waiting message: read the report and send the agent on with a concrete list of what is left ("don't
  wait, report open items").
- Before a restart, end the old run first, then start again — never both side by side in the same
  tree. See [[clear-and-subagents]], [[wait-loops-with-time-limit]].
