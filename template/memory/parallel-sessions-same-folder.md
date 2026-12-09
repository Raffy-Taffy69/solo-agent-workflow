---
name: parallel-sessions-same-folder
description: "A second Claude session in the same folder writes too — attribute foreign changes in git status first, never commit blindly"
metadata:
  type: feedback
---

**Why:** A second session ran in parallel in the same worktree and committed in the meantime (skill,
hook, plan). An agent reported the foreign files as "not mine"; sorting them out was only possible via
timestamps and `git log`. With two writers in the same tree, "git status clean before every run" cannot
be kept, and `git restore .` as a way back becomes dangerous.

**How to apply:** Do not adopt foreign changes as your own — first check `git log`, timestamps and
running agents, then tell the owner what belongs to whom. When committing, explicitly leave out foreign
files (`git add -A -- . ':!<path>'`). One session after the other is safer.
