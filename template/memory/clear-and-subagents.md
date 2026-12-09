---
name: clear-and-subagents
description: "Write item 0 before a /clear — running subagents may end or keep running; \"completed\" does not mean dead"
metadata:
  type: feedback
---

A `/clear` has already ended running subagents in the middle of a build. Others kept running across it
and reported back in the new session. And in the agent list, waiting agents showed as "completed" but
woke up as soon as their background test run ended.

**Why:** Once the lead thought a review agent was dead after the clear and started a second one; both
worked in the same tree and on the same report file. Another time, without a handover, a stray worktree
with a half-written report and an unknown branch would have been left behind.

**How to apply:**
- **Before the clear**, in `docs/status.md` item 0: which run is open, branch and intermediate commit,
  migration name, worktree path, report path, open conditions, and how the new session checks whether
  it is alive. Commit the unfinished report too.
- **After the clear**, do not start a successor while the old run is alive: is the report or its notes
  folder growing? Did commits arrive in the tree? Is a process running on the test slot? Only when
  everything has been still for 10 minutes, start again. If it is alive, send hints as a message to its
  ID.
- Otherwise a fix-up is a **new** run ([[save-usage-short-runs]]).
