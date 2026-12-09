---
name: signoff-as-html-preview
description: "Have large visible changes signed off as an HTML preview with individual rules — everything else as a choice menu in the terminal"
metadata:
  type: feedback
---

Layout of the preview: at the top the rules R1 … one by one, each as a card with "fits / change" and a
comment field; then "What it does not do" N1 …; drawn screens with rule numbers; at most five
questions; at the bottom "Copy answer" — the owner pastes the list into the session.

**Why:** A sentence in a draft was signed off together with the picture without standing out as a rule.
Individual rules make every commitment visible. But the preview costs effort, so it was later limited
to big things: "Questions here in the terminal, preview only for big things."

**How to apply:**
- Only for new screens or flows and the design of the interface. Everything else as a choice menu
  ([[choices-with-way-back]]).
- Put the preview into the plan right away: file to `plan/signoff/<nr>.html`, field `signoff` (`state`
  `open`) in `plan/tasks.json`, `/project-plan` — only then ask. Never as a loose file or a separate
  artifact.
- A rule whose question the owner has already answered counts as decided; say so.
- Reconcile several drafts for the same screen first ([[reconcile-drafts-before-presenting]]).
