---
name: agent-runs-stay-subagents
description: "Agent runs run as subagents in the Agent tool, not as separate sessions — the result comes back in the same turn"
metadata:
  type: feedback
---

The project agents (`builder`, `reviewer`, `architect`, `product`, `legal`, `app`, `consultant`) are
started as **subagents** through the Agent tool, not as separate sessions in the sidebar.

**Why:** The question "why not in a separate chat?" came up and was weighed. A subagent returns its
result in the same turn; the lead can merge right away and kick off the next slice. A separate session
would be more visible and have its own budget, but only reports back a short beginning and does not
know its role from `.claude/agents/*.md` on its own.

**How to apply:** Start runs with the Agent tool. Do not switch to separate sessions unasked. Create
visibility through the running report in `work/<agent>/`.
