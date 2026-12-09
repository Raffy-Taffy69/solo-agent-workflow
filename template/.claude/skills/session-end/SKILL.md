---
name: session-end
description: Session end — update status and decision log, publish the project plan, commit. Triggers: /session-end, "calling it a day", "end the session", "that's it for today".
---

# Session end

**Purpose:** next time, the owner — or a new session — should know within a minute where things
stand. There are **three places of record**, plus the commit message as the log.

## 1 · What happened?

`git status`, `git log --oneline` since the last session end, plus the conversation.
Result: **what was built, what was decided, what stood out**.

Do **not** take other people's changes in `git status` (a second session, a running agent) as your
own: check `git log`, timestamps and running agents first; leave them out explicitly when committing
(`git add -A -- . ':!<path>'`).

## 2 · The three places

| File | What | When |
|---|---|---|
| `docs/status.md` | item 0, where we stand, what blocks, what comes next | **always** — at a standstill only date and time |
| `docs/decisions.md` | decisions, one line each | only if one was taken |
| `plan/project-plan.html` | the overview | via the skill **`/project-plan`** — if not already done since the last task |

**`docs/status.md` stays one page** (at most 60 lines, **exactly one** `## ITEM 0`). Whatever is no
longer current goes out — the history is in git. No history notes ("until … this said …"), no
numbers without a source. **Replace** the old item 0, do not stack a new one on top (otherwise the
commit hook stops).

If an agent is still running at session end: in item 0 the branch, intermediate commit, worktree,
report path, open conditions and the check command for the new session ("is the run still alive?") —
see `docs/steering.md`, "Handover before `/clear`".

## 3 · Save

```bash
git add -A && git commit -m "<what this session did — and why>"
```

The commit message **is** the log: in English, first line what, then why and what stood out along
the way. The commit hook stops if a secret would go along.

Then `git push origin main` — **only if the owner has approved pushing for this repo** (ADJUST:
enter the approval and the target here). Only the main branch, never `--force`.
Without approval: do not push; say in the report that it is saved only locally.

## What does not happen here

Nothing goes outside except publishing your own plan to its existing address.
