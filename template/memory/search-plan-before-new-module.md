---
name: search-plan-before-new-module
description: "Before something counts as \"missing\" or a new module is created: search the plan with keywords of the subject"
metadata:
  type: feedback
---

**Why:** Asked about nightly end-to-end tests, the lead answered "complete journeys are missing",
created a new module and started a `product` run — although a journeys directory with its own tab had
existed for weeks. Only a follow-up question uncovered it; the module was withdrawn.

**How to apply:** `jq` over `plan/tasks.json` (title and description, several search words, also
synonyms), `ls plan/*.json`, the tab list in `plan/build-plan.py`. Search with keywords of the subject,
not only with the word from the question ("end-to-end" found nothing, "journey" would have found it).
