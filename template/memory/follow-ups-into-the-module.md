---
name: follow-ups-into-the-module
description: "A follow-up (A2.03b) gets module and block of its parent slice in the same turn"
metadata:
  type: feedback
---

**Why:** A module card showed "13 / 14" although eight items were open, because many follow-ups had been
created without a module. The owner therefore thought the module was almost done.

**How to apply:** The rule is in `plan/README.md` under "Rules". `plan/build-plan.py` warns on stderr,
`plan/check-plan.sh --form` rejects — watch for it after every build. V items stay in the backlog.
Related: [[free-only-after-decisions-grep]].
