---
name: wait-loops-with-time-limit
description: "Wait loops in agent runs only with a time limit — otherwise finished agents sit on the board as \"running\" for hours"
metadata:
  type: feedback
---

**Why:** Three finished review agents showed as active on the pipeline board for nine hours. The cause
were endless loops `until grep …; do sleep; done` on logs whose final line never came. The board is the
owner's view of the pipeline; a false "running" misrepresents the status.

**How to apply:** In every agent brief: wait loops only with a time limit (`timeout` or a counter) and
also on error final lines; end your own background work before handing in. On every completion message
the lead checks with the agent list and `ps` whether something got stuck. See
[[waiting-agent-hangs-silently]].
