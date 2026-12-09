---
name: free-only-after-decisions-grep
description: "A slice is free only after reading the full note and grepping docs/decisions.md — deferrals are often recorded only there"
metadata:
  type: feedback
---

A slice is not free just because `status` is open and `waiting` is empty.

**Why:** The lead offered a slice as "can start right away". It had read the note truncated. The owner
had deferred it that morning (recorded only in the decision log). A `builder` built it completely —
many files, one migration — and afterwards it was parked.

**How to apply:** Before every offer and every build brief, `grep -n "<nr>" docs/decisions.md | tail`
and read the note **completely** (not cut off). If it says "deferred", "not today" or "only after", the
slice is not free. Belongs with [[start-free-slices-yourself]].
