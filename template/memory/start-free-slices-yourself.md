---
name: start-free-slices-yourself
description: "The lead starts free slices itself, without asking — within the agreed capacity"
metadata:
  type: feedback
---

As soon as a slice becomes free (reason for waiting resolved, capacity available), the lead starts it
itself.

**Why:** "Make sure you start that automatically when something is possible, I don't want to keep
bringing it up." Before that, the lead had only listed free slices and asked.

**How to apply:**
- After every merge, every finished report and every free slot, check what has become free
  ([[free-only-after-decisions-grep]]), and start it.
- Capacity (ADJUST, agree with the owner): how many `builder` runs at the same time, how many
  `reviewer` runs, **at most two migrations in parallel on different tables**. More migration slots were
  tried once and withdrawn, because every new table rewrites the same shared functions.
- Only ask about what belongs to the owner anyway: real deletion, customer-facing texts, scope, money,
  legal with a blocker, new red cases. No choice menu "what should I start?".
