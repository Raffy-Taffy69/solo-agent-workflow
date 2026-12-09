# <project> — Decision log

<!-- Template for docs/decisions.md — the decision log. Copy, replace the placeholders, delete this comment.

     Rules:
     - Only the lead writes here. Agents propose in their report.
     - One decision = one line below, in the same turn in which it is made. Never change, never delete:
       if a decision is overturned, a new line is added that points to the old one.
     - The file gets long. Nobody reads it in one go: grep instead of reading.
         grep -n "A2.03" docs/decisions.md | tail        # everything about one slice
         grep -n "via choice" docs/decisions.md | tail   # the owner's latest decisions
     - Before every "free, can be built": grep for the number — deferrals are often recorded only here.
     - An earlier decision is the starting point, not an argument against something new.
     - The top holds only what always applies (direction, principles). If something at the top was
       overturned further down, the top is updated immediately — otherwise whoever reads only the
       header reads the wrong version. -->

Status YYYY-MM-DD

> **Direction:** <two or three sentences: what is being built, for whom, what is deliberately
> postponed. Reference to the line below that decided it.>

## What this is about

<One paragraph: the project in plain language.>

## What always applies

| Topic | Decision | Since |
|---|---|---|
| <e.g. approach> | <stages, milestone, who gets the product first> | YYYY-MM-DD |
| <e.g. language> | everything in English | YYYY-MM-DD |

## Decisions

<!-- Form of a line:
- **YYYY-MM-DD ~HH:MM <who> — <topic in five words>** (`<commit>`, report `work/<agent>/<file>.md`): <what was decided,
  for a choice menu the chosen option word for word>; <consequence: new task A2.05 / V-NN, deferred until …>.
  Who: "<owner> via choice", "lead" (reversible matters), "consultant" (if approved), "legal", …
-->
- **YYYY-MM-DD ~HH:MM owner via choice — <topic>** (`<commit>`): <decision>; <consequence>.
