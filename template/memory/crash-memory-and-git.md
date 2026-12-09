---
name: crash-memory-and-git
description: "Measure memory before large agent waves; after every crash check git for empty objects"
metadata:
  type: feedback
---

**Why:** The virtual machine (here WSL on Windows) crashed twice after the host could no longer commit
memory — taking all running agents with it. The VM's memory limit did not help; the host had committed
almost everything without visible processes explaining it. The second crash damaged the commit that was
being written at that moment (empty object files).

**How to apply:**
- Before large waves, measure the host's commit charge (on Windows: committed memory against the commit
  limit). If little is free: restart the host first, then start agents.
- After every crash: `find .git/objects -type f -empty` and `git fsck --no-dangling`.
- Repair without data loss: move empty objects aside, point the ref to the intact predecessor,
  `git reset` (mixed), commit again.
- File briefs beforehand ([[file-briefs-before-start]]).
