---
name: worktree-during-agent-runs
description: "Whoever starts agent runs does not touch their territory while they run — \"git status clean\" applies to the start, not the runtime"
metadata:
  type: feedback
---

**Why:** Three runs started on a clean tree; the lead kept working in the meantime — among other
things on exactly the file a review run was supposed to check. When measuring began, ten changed files
were in the tree. On top of that, two runs overwrote a helper file in the shared notes folder. A report
that carries one commit in its title and measured a different state is worse than no report: it looks
verifiable. And a counter-check that removes something in the same tree and puts it back destroys
other people's work.

**How to apply:** After the start, only work on files that lie in no territory (steering files, plan,
reports). Every run gets the commit it should measure on and its own `git worktree`. Note files per run
go into their own subfolder.
